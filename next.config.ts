import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Removed output: 'export' to enable API routes
  trailingSlash: true,
  images: {
    unoptimized: true
  },
  experimental: {
    // The stylesheet is about 5 KB gzipped, so inlining it costs little and saves a render-blocking request.
    inlineCss: true,
    staleTimes: {
      dynamic: 600, // 10 minutes - matches ISR revalidate period
    },
  },
  // V8 compiles a script's functions lazily, on the main thread, the first time each one runs. Nearly all of the
  // client JS runs at startup, so that compiling made one long task. This hint has Chrome compile every function
  // while the script streams in, off the main thread (https://v8.dev/blog/explicit-compile-hints). It is added
  // after minification so the minifier can't strip it.
  webpack(config, { dev, isServer, webpack }) {
    if (!dev && !isServer) {
      config.plugins.push(
        new webpack.BannerPlugin({
          banner: "//# allFunctionsCalledOnLoad",
          raw: true,
          test: /\.js$/,
          stage: webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT,
        })
      );
    }
    return config;
  },
};

export default nextConfig;
