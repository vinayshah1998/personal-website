---
title: "Reviving a MacBook Pro: From Dusty Junk to Personal Media Server"
date: "2025-01-15"
tags: ["linux", "ubuntu", "homelab", "self-hosting", "hardware"]
excerpt: "How I transformed a broken MacBook Pro with a dead screen into a fully functional Linux server hosting my personal media library, complete with remote access and automated music downloading."
---

# Reviving a MacBook Pro: From Dusty Junk to Personal Media Server

## A broken MacBook's second life

My old laptop was a MacBook Pro 13,2 from 2016 (dual-core i5, 8 GB RAM), sitting unused with a broken screen backlight. You needed a headlamp to see what was on the display. I turned it into a Linux server for my music library.

## Getting to a bootable state

The laptop had three hardware problems:
- The screen backlight was dead. I needed a headlamp just to see anything.
- The keyboard and trackpad didn't work.
- There was no WiFi.

The CPU, RAM, and storage were fine. I backed up the existing data to an external drive, downloaded the Ubuntu Server LTS ISO, made a bootable USB drive, and installed Ubuntu with a headlamp strapped on, navigating the installer by flashlight.

## The hardware

### The display

With no backlight, the laptop was effectively headless. I connected an external monitor over HDMI, Ubuntu detected it, and it became the display for the rest of the setup.

### Broadcom WiFi

This was the most frustrating part. The MacBook Pro uses a Broadcom WiFi chip, which has poor Linux support. It couldn't connect to 2.4 GHz networks, didn't detect 5 GHz networks at all, and kept dropping into a low-power mode where it stopped responding.

```bash
# Install Broadcom drivers
sudo apt-get install bcmwl-kernel-source

# Modify power management settings
sudo nano /etc/modprobe.d/broadcom.conf
# Added: options wl power_save=0
```

With the driver installed and power saving off, both 2.4 GHz and 5 GHz networks appeared.

### Keyboard and trackpad

The built-in keyboard and trackpad didn't work under Ubuntu. The cause was missing Apple-specific input drivers.

```bash
sudo apt-get install xserver-xorg-input-all
sudo apt-get install xserver-xorg-input-evdev
```

After installing the input drivers and rebooting, both worked.

### The Touch Bar

I found some third-party drivers for the Touch Bar, but after several hours of trying to get them working, I gave up. It stays dark, and I don't miss it.

## Remote access

### SSH

```bash
# Install OpenSSH server
sudo apt-get install openssh-server

# Enable SSH service
sudo systemctl enable ssh
sudo systemctl start ssh
```

That gave me SSH from any device on my local network.

### Remote desktop

I wanted full GUI access for the first round of configuration, so I set up remote desktop with xrdp. It took longer than it should have:
1. Followed advice from Gemini 2.5 Pro that sent me down the wrong path
2. Ended up configuring WireGuard VPN settings that weren't needed
3. Could almost connect, but kept getting disconnected during login
4. Windows Remote Desktop client had a bug that needed a specific setting disabled
5. Forgot to open firewall port 3389 for TCP

What worked:

```bash
# Install xrdp
sudo apt-get install xrdp

# Enable firewall access
sudo ufw allow 3389/tcp

# In Windows RDP client: Disable "RemoteFX" in advanced settings
```

After I reverted the WireGuard changes and opened the port, remote desktop worked. The WireGuard detour cost me hours, and it came from taking the model's advice without checking it.

### Lid sleep

Closing the lid put the laptop to sleep and dropped every connection.

```bash
sudo nano /etc/systemd/logind.conf
# Set: HandleLidSwitch=ignore

sudo systemctl restart systemd-logind
```

Now the lid can stay closed and the server keeps running.

## A music server with Navidrome

I chose [Navidrome](https://www.navidrome.org/), an open-source music server that works with Subsonic and Airsonic clients.

My music library was on an external backup drive, at this path:

```
/media/vinay-shah/Backup/.HFS+ Private Directory Data^M/dir_4416437
```

The HFS+ formatting from macOS and the odd directory names caused permission errors, and custom library locations kept failing with access denied. I moved the music to Navidrome's default library location (`/var/lib/navidrome/music`), which avoided the permission problems.

My whole library was in ALAC (Apple Lossless), which Navidrome couldn't play. I wrote a batch conversion script:

```bash
#!/bin/bash
# Convert ALAC to FLAC recursively

find . -name "*.m4a" | while read file; do
    ffmpeg -i "$file" -c:a flac "${file%.m4a}.flac"
done
```

After converting about 15 GB of music overnight, everything played through Navidrome.

### Tailscale

Rather than expose ports to the internet, I used [Tailscale](https://tailscale.com/), a mesh VPN. It needs no port forwarding, encrypts traffic end to end, and lets me reach Navidrome on port 4533 from my phone or any other laptop on the tailnet.

## Docker

To keep services isolated, I moved everything into Docker:

```bash
# Install Docker
sudo apt-get install docker.io docker-compose

# Navidrome docker-compose.yml
version: '3'
services:
  navidrome:
    image: deluan/navidrome:latest
    ports:
      - "4533:4533"
    volumes:
      - ./data:/data
      - ./music:/music
    restart: unless-stopped
```

Each container can run its own Tailscale client, which gives it its own address on the VPN instead of sharing the host's network.

### Automated Music Downloading with Soulseek

The final piece: automating music acquisition. I set up [slskd](https://github.com/slskd/slskd), a self-hosted Soulseek client with a web interface.

**Why Soulseek?**
- Large community sharing high-quality music files
- Active for 20+ years
- Finds rare/obscure music that streaming services don't have

**Setup:**
```yaml
# docker-compose.yml for slskd
version: '3'
services:
  slskd:
    image: slskd/slskd:latest
    ports:
      - "5030:5030"
    volumes:
      - ./downloads:/var/slskd/downloads
      - ./config:/var/slskd/config
    restart: unless-stopped
```

Now I can:
1. Search for music through slskd web interface
2. Queue downloads that run automatically
3. Files save directly to Navidrome's music folder
4. Navidrome scans and adds them to my library

## Where it ended up

The broken laptop is now a headless Ubuntu Server 22.04 machine that I reach over SSH, RDP, and Tailscale, running Navidrome in Docker. It cost nothing, since I already had the hardware, and it draws about 15 W at idle. The whole project took about two weeks of evenings, 15 to 20 hours in total.
