export const topics = {
  'send-large-files': {
    title: 'Send large files directly',
    intro: 'Share archives, project files and original media through a direct connection between two browsers.',
    details: [
      'Choose the files, share the private invitation, and keep both tabs open until the files have been saved.',
      'For larger files, use a browser with direct disk saving and make sure the recipient has enough free space.',
    ],
  },
  'send-large-video-files': {
    title: 'Send large video files',
    intro: 'Share original clips, exports and production footage from your computer.',
    details: [
      'SendUncut reads the file as bytes. The format, codecs, frame rate and metadata are preserved with the file.',
      'The transfer rate depends on the sender’s upload speed, the recipient’s download speed and the connection between the browsers.',
    ],
  },
  'share-4k-video': {
    title: 'Share original 4K video',
    intro: 'Share a 4K source clip or a finished export with the person who needs the original.',
    details: [
      'Select the actual source file on your device. Sending that file preserves the video settings and any metadata it already contains.',
      'Make sure the recipient has enough storage and suitable software to open the original format.',
    ],
  },
  'send-video-without-compression': {
    title: 'Send video without compression',
    intro: 'Send the same video bytes you selected, with SHA-256 verification after the recipient saves.',
    details: [
      'Whatever compression the video already uses stays intact. SendUncut does no additional encoding, resizing or metadata processing.',
      'Use the transfer-time calculator to estimate how long your file may take to arrive.',
    ],
  },
  'send-raw-photos': {
    title: 'Send original RAW photos',
    intro: 'Share camera originals and editing sidecars with one recipient.',
    details: [
      'Select your RAW files and their sidecar files together when both are needed for editing.',
      'The recipient chooses which files to save and can select a destination folder on supported browsers.',
    ],
  },
  'p2p-file-transfer': {
    title: 'Browser-to-browser file transfer',
    intro: 'A direct WebRTC connection carries file bytes from the sender to the recipient.',
    details: [
      'A signaling service exchanges temporary connection information so that the browsers can find one another.',
      'Some networks prevent direct connections. Try a different network if the browsers cannot connect.',
    ],
  },
  'private-file-sharing': {
    title: 'Private file sharing with one person',
    intro: 'Share a single-recipient link and approve the recipient when they connect.',
    details: [
      'Compare the verification code together over a trusted channel. File details become available after both people confirm the match.',
      'Treat the link as private and share it only with the intended recipient.',
    ],
  },
  help: {
    title: 'Transfer help',
    intro: 'Keep the sender and recipient online, with both transfer tabs open.',
    details: [
      'If the invitation expires, ask the sender to create a fresh one. Once used, the invitation cannot be redeemed by another browser.',
      'Use desktop Chrome or Edge for files that need to be saved directly to disk. Other browsers receive the files first and then offer them as downloads, up to the limit shown before you join.',
      'If verification fails, create a new transfer and keep the original file available throughout.',
      'If the connection drops, keep both tabs open. The transfer continues by itself when the connection returns within 10 minutes.',
      'For a single large file, choose Save with checkpoints to keep partial progress on disk. If the transfer stops, open a new invitation and choose Continue a partial file. Do not select the partial file in a normal save window, because the browser empties it.',
      'For several files or a folder, open a new invitation and choose the same destination folder. Files that already match are checked and skipped, and only the file that was interrupted starts again.',
      'The desktop Chromium automated test transferred a 1 GB file between two local browser sessions and checked the saved bytes. Larger sizes and independent networks still need validation.',
    ],
  },
  privacy: {
    title: 'Privacy',
    intro: 'File bytes move over the connection between the sending and receiving browsers.',
    details: [
      'The service processes IP addresses and temporary session information to connect peers and limit abuse. A direct connection can expose network addresses to the other peer.',
      'File names and integrity digests travel over the established connection. Invitation material in the URL fragment is processed by the browser.',
      'The receiving browser writes the files to the location selected by the recipient. Closing the session clears the current transfer from the page.',
      'Browsers that cannot save straight to disk keep a temporary copy of large files in their private storage. It is deleted the next time you open the transfer page after closing the tab, or when you clear site data.',
      'If you save a local summary, this browser retains the date, file count and byte count until you clear the history.',
      'The signaling service logs aggregate counts of invitations, approvals, denied joins and reported outcomes. These counts contain no addresses, file details or invitation identifiers.',
    ],
  },
  terms: {
    title: 'Acceptable use',
    intro: 'Share files that you own or have permission to distribute.',
    details: [
      'Keep your own copy of important files, and send invitations only to the intended recipient.',
      'Use SendUncut for lawful transfers. Do not send malicious files or use the service to interfere with other users.',
    ],
  },
  'supported-browsers': {
    title: 'Browser compatibility and tested limits',
    intro: 'Support depends on File System Access capabilities rather than browser version numbers alone.',
    details: [
      'Desktop Chrome and Edge support direct streaming to a chosen file or folder, single-file checkpoints, and large transfers bounded by disk space.',
      'Other browsers, including phones, receive into private browser storage and then offer each file as a download. The limit is the storage the browser allows, shown before you join, and the device needs room for both copies. Without that storage the limit is 128 MB.',
      'Automated Chromium tests have verified 1 GB transfers and checkpoint recovery locally. Independent cross-network 10 GB and 50 GB benchmarks are still pending.',
      'Connections currently require a direct WebRTC path; networks behind strict symmetric NATs or firewalls may need a hotspot until controlled relay support is enabled.',
    ],
  },
} as const;

export function siteOrigin() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!configured && !vercel) return;
  const origin = new URL(configured || 'https://' + vercel);
  if (origin.protocol !== 'https:' || origin.username || origin.password) throw new Error('Configure an HTTPS site origin.');
  return new URL(origin.origin);
}
