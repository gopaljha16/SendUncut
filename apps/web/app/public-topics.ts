export type Topic = {
  title: string;
  intro: string;
  details: string[];
  sections?: { heading: string; points: string[] }[];
};

export const topics = {
  'send-large-files': {
    title: 'Send large files directly',
    intro: 'Share archives, project files and original media through a direct connection between two browsers.',
    details: [
      'Choose the files, share the private invitation, and keep both tabs open until the files have been saved.',
      'For larger files, use a browser with direct disk saving and make sure the recipient has enough free space.',
    ],
    sections: [
      {
        heading: 'How to send a large file',
        points: [
          'Open the transfer page and choose your files or a whole folder.',
          'Create an invitation and send the private link or QR code to one person.',
          'Approve them when they join, then compare the verification code with each other.',
          'The recipient picks where to save, and the files stream across.',
        ],
      },
      {
        heading: 'Before a very large transfer',
        points: [
          'Plug in both laptops and turn off automatic sleep. The page keeps the screen awake while files move.',
          'Use a wired connection or strong Wi-Fi. The slower of the sender’s upload and the recipient’s download sets the pace.',
          'For one large file, the recipient should choose Save with checkpoints so a stopped transfer can continue.',
        ],
      },
    ],
  },
  'send-large-video-files': {
    title: 'Send large video files',
    intro: 'Share original clips, exports and production footage from your computer.',
    details: [
      'SendUncut reads the file as bytes. The format, codecs, frame rate and metadata are preserved with the file.',
      'The transfer rate depends on the sender’s upload speed, the recipient’s download speed and the connection between the browsers.',
    ],
    sections: [
      {
        heading: 'Plan the time',
        points: [
          'Upload speed is usually the limit. A 50 GB project takes about 1 hour 7 minutes at 100 Mbps and about 5 hours 33 minutes at 20 Mbps.',
          'These are best-case figures. Use the transfer time calculator with the result of a speed test.',
        ],
      },
      {
        heading: 'Keep a project together',
        points: [
          'Choose the whole project folder so clips, audio and project files keep their layout.',
          'If the transfer stops, send the folder again. Files the recipient already has are checked and skipped.',
        ],
      },
    ],
  },
  'share-4k-video': {
    title: 'Share original 4K video',
    intro: 'Share a 4K source clip or a finished export with the person who needs the original.',
    details: [
      'Select the actual source file on your device. Sending that file preserves the video settings and any metadata it already contains.',
      'Make sure the recipient has enough storage and suitable software to open the original format.',
    ],
    sections: [
      {
        heading: 'How big is 4K footage?',
        points: [
          'A 100 Mbps 4K clip uses about 0.75 GB per minute, so ten minutes is about 7.5 GB.',
          'Editing formats such as ProRes are many times larger. The video size calculator gives an estimate from the bitrate.',
        ],
      },
      {
        heading: 'Why messaging apps change your video',
        points: [
          'Many chat apps re-encode video to save space, which lowers resolution and detail.',
          'SendUncut sends the file itself, so the recipient gets the same resolution, frame rate and color information.',
        ],
      },
    ],
  },
  'send-video-without-compression': {
    title: 'Send video without compression',
    intro: 'Send the same video bytes you selected, with SHA-256 verification after the recipient saves.',
    details: [
      'Whatever compression the video already uses stays intact. SendUncut does no additional encoding, resizing or metadata processing.',
      'Use the transfer-time calculator to estimate how long your file may take to arrive.',
    ],
    sections: [
      {
        heading: 'How to check that nothing changed',
        points: [
          'Both browsers calculate a SHA-256 hash while the file moves. The transfer is marked verified only when the two match.',
          'To check independently on Windows, run Get-FileHash on the saved file. On a Mac, run shasum -a 256. Compare the result with the hash on the completion screen.',
        ],
      },
      {
        heading: 'What can still look different',
        points: [
          'The file’s modified date on disk becomes the time it was saved. Dates stored inside the video are untouched.',
          'A player without HDR or codec support can show the same file differently.',
        ],
      },
    ],
  },
  'send-raw-photos': {
    title: 'Send original RAW photos',
    intro: 'Share camera originals and editing sidecars with one recipient.',
    details: [
      'Select your RAW files and their sidecar files together when both are needed for editing.',
      'The recipient chooses which files to save and can select a destination folder on supported browsers.',
    ],
    sections: [
      {
        heading: 'Sending a full shoot',
        points: [
          'One transfer can include up to 5,000 files. Choose the card or job folder to keep its subfolders.',
          'For a larger shoot, send it in batches or as a ZIP file.',
        ],
      },
      {
        heading: 'Continuing after an interruption',
        points: [
          'Ask the recipient to choose the same destination folder in the new transfer.',
          'Photos that already match are checked and skipped, so only missing ones are sent.',
        ],
      },
    ],
  },
  'p2p-file-transfer': {
    title: 'Browser-to-browser file transfer',
    intro: 'A direct WebRTC connection carries file bytes from the sender to the recipient.',
    details: [
      'A signaling service exchanges temporary connection information so that the browsers can find one another.',
      'Some networks prevent direct connections. Try a different network if the browsers cannot connect.',
    ],
    sections: [
      {
        heading: 'What happens when you connect',
        points: [
          'Each browser asks a STUN server how it appears on the internet, then the signaling service passes those details to the other browser.',
          'The browsers connect to each other and encrypt everything with DTLS. File bytes never pass through the signaling service.',
          'If no direct route exists and the sender agrees, the same encrypted connection can run through a relay where one is available.',
        ],
      },
      {
        heading: 'When a direct connection fails',
        points: [
          'Some company, school and mobile networks block browser-to-browser connections.',
          'Turn off a VPN, or connect one device to a mobile hotspot, and create a new invitation.',
          'On the same network, transfers usually stay local and can run much faster than your internet plan.',
        ],
      },
    ],
  },
  'private-file-sharing': {
    title: 'Private file sharing with one person',
    intro: 'Share a single-recipient link and approve the recipient when they connect.',
    details: [
      'Compare the verification code together over a trusted channel. File details become available after both people confirm the match.',
      'Treat the link as private and share it only with the intended recipient.',
    ],
    sections: [
      {
        heading: 'What each safeguard does',
        points: [
          'The link works for one recipient and expires if it is not used.',
          'You approve the recipient before the browsers connect.',
          'The verification code shows that no one is sitting between the two browsers. Read it aloud on a call rather than sending it beside the link.',
        ],
      },
      {
        heading: 'What the service can see',
        points: [
          'It sees IP addresses and the timing of the session. It does not receive file names, sizes, contents or hashes.',
          'The other person’s browser can see your IP address, as with any direct connection.',
        ],
      },
    ],
  },
  help: {
    title: 'Transfer help',
    intro: 'Keep the sender and recipient online, with both transfer tabs open.',
    details: [
      'If the invitation expires, ask the sender to create a fresh one. Once used, the invitation cannot be redeemed by another browser.',
      'Use desktop Chrome or Edge for files that need to be saved directly to disk. Other browsers receive the files first and then offer them as downloads, up to the limit shown before you join.',
      'If a direct connection is blocked, the sender may see Use encrypted relay. It suits smaller transfers, because the relay has a size limit and a monthly limit.',
      'If verification fails, create a new transfer and keep the original file available throughout.',
      'If the connection drops, keep both tabs open. The transfer continues by itself when the connection returns within 10 minutes.',
      'For a single large file, choose Save with checkpoints to keep partial progress on disk. If the transfer stops, open a new invitation and choose Continue a partial file. Do not select the partial file in a normal save window, because the browser empties it.',
      'For several files or a folder, open a new invitation and choose the same destination folder. Files that already match are checked and skipped, and only the file that was interrupted starts again.',
      'We have checked transfers up to 1 GB byte for byte. Larger files are supported, but test one with your recipient before a deadline.',
    ],
  },
  privacy: {
    title: 'Privacy',
    intro: 'File bytes move over the connection between the sending and receiving browsers.',
    details: [
      'The service processes IP addresses and temporary session information to connect peers and limit abuse. A direct connection can expose network addresses to the other peer.',
      'If a direct connection is blocked, the sender may be offered a relay. It is used only after the sender agrees, and both people see an Encrypted relay label. The relay provider can see both IP addresses, the timing and the amount of data. It cannot read the files, because they stay encrypted between the two browsers.',
      'File names and integrity digests travel over the established connection. Invitation material in the URL fragment is processed by the browser.',
      'The receiving browser writes the files to the location selected by the recipient. Closing the session clears the current transfer from the page.',
      'Browsers that cannot save straight to disk keep a temporary copy of large files in their private storage. It is deleted the next time you open the transfer page after closing the tab, or when you clear site data.',
      'If you save a local summary, this browser retains the date, file count and byte count until you clear the history.',
      'The signaling service logs aggregate counts of invitations, approvals, denied joins, relay use and reported outcomes. These counts contain no addresses, file details or invitation identifiers.',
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
      'We have checked transfers up to 1 GB byte for byte in Chromium. We have not yet measured 10 GB and 50 GB transfers between separate networks.',
      'Some company, school and mobile networks block direct connections. The sender is then offered an encrypted relay if one is available and the transfer fits its limits. Otherwise, try a mobile hotspot.',
    ],
  },
} satisfies Record<string, Topic>;

export function siteOrigin() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!configured && !vercel) return;
  const origin = new URL(configured || 'https://' + vercel);
  if (origin.protocol !== 'https:' || origin.username || origin.password) throw new Error('Configure an HTTPS site origin.');
  return new URL(origin.origin);
}

/** Preview image for links shared in chats and social posts. It needs an absolute address. */
export function shareImages() {
  const origin = siteOrigin();
  return origin && [{ url: new URL('/og.png', origin), width: 1200, height: 630, alt: 'SendUncut: send original files, lose nothing' }];
}
