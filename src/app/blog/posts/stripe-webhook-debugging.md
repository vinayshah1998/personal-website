---
title: "Why My Stripe Webhooks Were Failing: A Production Debugging Story"
date: "2026-01-29"
tags: ["stripe", "webhooks", "railway", "express", "debugging", "production"]
excerpt: "How I tracked down why Stripe subscriptions weren't updating in my Chrome extension: a wrong webhook URL, and a loud log line that wasn't the cause."
---

# Why My Stripe Webhooks Were Failing: A Production Debugging Story

## The symptom

I had just switched my Chrome extension's backend from Stripe test mode to production. Users could complete the checkout flow, and I could see their subscriptions in the Stripe Dashboard. But the extension stubbornly showed "No active subscription."

Even creating a brand new account with a fresh subscription didn't work. The subscription existed in Stripe, but my app had no idea.

## How status reaches the app

```
User completes checkout
        ↓
Stripe fires webhook events
        ↓
Backend receives webhook → Updates database
        ↓
Extension fetches status → Shows "Active" or "Trial"
```

My database only learns about a subscription from a webhook. If webhooks fail, the database never hears about it, whatever Stripe shows.

## The investigation

### Step 1: Check webhook delivery status

My first stop was the Stripe Dashboard under Developers → Webhooks. I clicked on my webhook endpoint and checked the recent deliveries.

The result was a mix of 404 and 502 errors, and not a single successful delivery. So the problem was between Stripe and my handler, not in the handler's logic.

### Step 2: The 502 errors

A 502 from Railway means the proxy in front of my app got no good answer from it. My Railway deployment logs were full of this:

```
ValidationError: The 'X-Forwarded-For' header is set but the Express
'trust proxy' setting is false (default). This could indicate a
misconfiguration which would prevent express-rate-limit from accurately
identifying users.
```

Railway runs your app behind a reverse proxy. The client's real IP address arrives in the `X-Forwarded-For` header, not on the socket. The `express-rate-limit` middleware checks for that header, and complains when Express isn't configured to trust it.

The fix for that error:

```typescript
const app = express();

// Trust proxy for Railway (required for express-rate-limit)
app.set('trust proxy', 1);
```

This tells Express to trust one proxy hop and take `req.ip` from `X-Forwarded-For`. Without it, the rate limiter sees the proxy's IP for every request, so all users share one limit.

I first read that log line as the crash behind the 502s. It wasn't. express-rate-limit 7.5.1, the version I had, catches its own validation errors and logs them with `console.error`, then keeps serving the request. The 502s stopped after the redeploy that added `trust proxy`, but I never pinned down what caused them. A loud error in the logs is not proof that it caused the failure you're chasing.

### Step 3: The 404 errors

With the 502s gone, I had Stripe resend a webhook. This time I got a clear 404 response:

```html
<!DOCTYPE html>
<html lang="en">
<head><title>Error</title></head>
<body>
<pre>Cannot POST /</pre>
</body>
</html>
```

My webhook URL in Stripe pointed to the root path `/` instead of `/webhooks/stripe`. When I set up the webhook, I must have left out the path. The URL should have been:

```
https://my-app.up.railway.app/webhooks/stripe
                                 ^^^^^^^^^^^^^^^^
                                 This part was missing
```

### Step 4: Verify the fix

After updating the webhook URL in the Stripe Dashboard, I resent the event. This time:

- HTTP 200 response
- Logs showed: `Webhook received: customer.subscription.created`
- Database updated with `status: trialing`
- Extension finally showed "Trial"

## The two bugs

| Issue | Symptom | Fix |
|-------|---------|-----|
| Missing `trust proxy` | Validation errors in the logs (not fatal) | `app.set('trust proxy', 1)` |
| Wrong webhook URL | 404 errors | Add `/webhooks/stripe` to URL |

The 502s are the part I can't explain. They stopped after the redeploy that added `trust proxy`, and that setting by itself doesn't account for them. The wrong URL was the bug that kept subscriptions from updating.

## What I'd do first next time

### Check webhook delivery status before the code

When subscription status isn't updating, go straight to Stripe Dashboard → Webhooks → Recent deliveries. The HTTP status codes tell you where to look:

- **200**: Webhook delivered, issue is in your handler code
- **400**: Signature verification failed (wrong secret)
- **404**: Wrong URL path
- **500/502**: Server error (check logs)

### Set `trust proxy` behind a proxy

If your app runs behind one proxy, as on Railway, set this early in your Express setup:

```typescript
app.set('trust proxy', 1);
```

The `1` is the number of proxy hops. Check how many your host puts in front of you. This setting affects:
- `req.ip`. Without it, you get the proxy's IP, not the client's
- Rate limiting, which keys on `req.ip`
- Secure cookies, because `req.secure` checks the `X-Forwarded-Proto` header

### Treat test and production webhooks as separate

When switching from Stripe test mode to production:
- Create a **new** webhook endpoint for production
- Get a **new** webhook signing secret
- Update your environment variables
- Test with a real event before assuming it works

### Log every webhook you receive

I added these logs:

```typescript
// After signature verification
console.log(`Webhook received: ${event.type}, id: ${event.id}`);

// After processing
console.log(`Processed ${event.type}: ${subscription.id}, status: ${subscription.status}`);
```

Without a log line on success, you can't tell whether webhooks arrive at all.
