# How Brewhouse works

One chat per project folder. Each message goes to **Latte** (Claude), **Mocha** (Codex) or **Matcha** (Gemini), using the official `claude`, `codex` and `agy` apps and their own sign-ins.

## Setup

Needs Windows, Node 22.12 or newer, and `claude` and `codex` signed in. Matcha also needs the Antigravity CLI (`agy`), signed in.

1. `npm install`
2. `npm run check-windows` (all lines should say PASS)
3. `npm start`

`npm test` runs the tests with stand-ins for both apps, so it spends no usage. `npm run dev` rebuilds and reloads the window when files in `src/ui` change; after changes in `src/main` or `src/core`, close Brewhouse and start it again.

## Projects and chats

A project is a folder and can hold many chats, which share its files, trust and lock. Projects sit as pictures on the left rail, and several can work at once. A dot shows which is working, waiting for you, done or unfinished. **Quick chat** opens a chat in a folder of its own for general questions.

- **Search** (Ctrl+F) looks through every chat in every project and jumps to the message.
- **Notifications:** when a reply finishes or an AI needs you, Windows shows a notification and the taskbar button flashes, unless you are already looking at that project. Notifications carry the project name, never chat text.
- **Reply** and **Copy** icons appear when you point at a message; code blocks have their own copy icon. A reply sends a short quote of that message with yours.
- **Handoff notes** are your summary of a chat, passed to each AI. **Preferences** are instructions for every AI in every project.

## Messages

Enter sends. Ctrl+Enter or Shift+Enter makes a new line. While an AI works, Enter queues the message: it sends after the reply, or waits for you if the run was stopped or failed. Ctrl+Enter with an empty box (or "Send now") slips it into the running reply. A queued message and what you have typed are kept when Brewhouse closes; the queued one then waits for you instead of sending by itself. Pasted pictures and attached files are not kept.

Ctrl+V pastes a screenshot (up to 10, 5 MB each), saved unencrypted in the app's data folder. A full file path in a chat is clickable: pages (HTML), PDFs and pictures open wherever they are, and other documents open when they are inside the project. Anything else, including programs and scripts, is only shown in File Explorer.

## Board

Each project has a small board (Ctrl+G): **Ongoing** and **To do**, with completed cards listed below with their date. Work that is built but not tried is tagged **to try**.

Latte and Mocha can read the open cards and ask for changes in their reply. Brewhouse applies them and notes what changed in the chat. They are asked to keep it up to date as they work: to Ongoing when they start, **to try** once built, and completed when you say it works. They can add and move cards, not delete them. Tell them not to if you would rather do it yourself.

## Accounts, models and usage

Open your profile (the picture at the bottom of the rail) to add accounts, label them Personal or Work, and switch. Switching a chat to another account starts a new AI session; you see the earlier text it will receive before confirming. Each added account has its own folder under `profiles` in the app's data folder. Sign in on each computer and do not copy those folders.

**Check sign-in** also refreshes usage. Model and effort are chosen for each AI in each chat. Claude offers Sonnet, Opus and Haiku (Fable is left out because it can use paid usage credits). The Codex list comes from Codex.

## Matcha (Gemini)

Matcha **only reads**. Every run has Antigravity's sandbox on and denies writing files, commands, MCP tools and web actions. It has one account, the one `agy` is signed in to; Brewhouse never reads that sign-in. Effort is part of the model's name, and a queued message waits until the reply ends.

## Attachments

Paste a picture, or use the paperclip (**+** on the phone) to attach up to 10 files: pictures up to 5 MB, other files up to 10 MB (12 MB together from the phone). They are saved in Brewhouse's data folder, not your project, and the AI is told where to open them. What an AI can read inside a file depends on its type.

## Arranging projects

Drag the pictures down the left to reorder them. Drop one onto another to make a group; click a group to open or close it. Right-click for the same moves, and to name or ungroup a group.

## Last time

When an AI finishes a piece of work it notes, in the same reply, where things stand, the next step and any open question. Come back after three hours or more and that note shows above the message box, on the PC and the phone. **Do the next step** puts it in the box; it is never sent by itself. **Chat → Last time note** opens it at any time, and you can edit it there.

## Files and editor

**Files** in the right panel, or **Ctrl+Shift+E**, swaps the chat for an editor on the project's own folder. Press it again, or **‹ Chat**, to go back.

- Pick a file, edit it and press **Ctrl+S**. Line endings stay as they were.
- **Show changes** compares the file with your last commit: red lines were removed, green ones added, and **Undo this change** puts a part back (then save). It needs a Git folder you have trusted, and shows every change since the commit, not only an AI's.
- A file an AI changes reloads by itself. If you have unsaved text in it, you are asked which version to keep.
- Unsaved text is kept when Brewhouse closes.
- **Ctrl+Tab** turns Show changes on or off, wherever the cursor is.
- **Terminal**, or **Ctrl+`**, opens PowerShell under the editor, in the project's folder, for git, npm, firebase and the rest. The folder must be trusted. **+** adds another (up to six), and **Ctrl+1** to **6** go to that terminal, opening it if it is not there yet. **Ctrl+`** hides them, so one can run `npm run dev` while you type git commands in another. Each project keeps its own while Brewhouse is open; closing Brewhouse ends them. The AIs cannot type into it.
- Text files up to 2 MB. Nothing outside the project folder, and nothing inside `.git`, can be opened. The phone does not have the editor.

## Browser

**View → Browser**, or **Ctrl+Shift+Q**, swaps the chat for a browser of its own, for a web page such as your dev server. It works wherever the cursor is, including in a terminal or while the page itself has the keyboard. Press it again to go back to where you were (the editor or the chat), or press **‹ Chat** to go to the chat. Start a server in a terminal (such as `npm run dev`) and its address is offered as a button, or type one: `localhost:5173`, `5173` or `https://example.com`. **Ctrl+L** goes to the address, **Ctrl+R** or F5 reloads, and **Alt+Left** and **Alt+Right** go back and forward; there is also a button to open the page in your usual browser. **Editor** and **Terminal** in its top bar jump to those parts.

Each project keeps its own page and the address it was on. The page runs apart from Brewhouse with its own cookies, cannot ask for the camera, location or other permissions, cannot download files, and only follows web addresses (`http` and `https`). It is drawn over the window, so a pop-up that opens on top of it can be hidden behind it: go back to the chat first. It is only on the laptop, not in a browser on another computer.

## Another computer, in a browser

A device you pair now can open the whole Brewhouse window in its browser, from the same address as the phone page plus `/desk`. A computer is sent there by itself after pairing (add `?phone` to the address to see the phone page instead). The work stays on the laptop: its files, AI sign-ins and terminals. The browser is a window into it, so the laptop must be on, awake and running Brewhouse.

- In Chrome or Edge, **View → Full screen with all shortcuts** makes Ctrl+T, Ctrl+N, Ctrl+W, Ctrl+Tab and Ctrl+1 to 6 reach Brewhouse; hold Esc to leave. Outside full screen, and always in Firefox, the browser keeps some of them.
- Chat, board, search, the editor with Show changes, up to six terminals, the "last time" note, usage and accounts all work as on the laptop. In Chrome, choose ⋮ then **Install app** for its own window; Ctrl+Tab and Ctrl+1 to 6 may be taken by a browser tab, and work in the installed window.
- **Open folder** shows the laptop's drives and folders in the browser. Restart works too.
- It shares the laptop's one open project: switching project on one screen switches the other. A question, such as "Trust this folder?", shows on both and the first answer wins.
- Not available from a browser: signing in to an account, opening files in their own programs, choosing a project picture, and the phone settings.
- Only devices paired after this was added get it. Older ones keep chat and board only; remove one and pair it again to change that. The pairing text says what the access allows, and Profile → Devices lists each device's level.
- Profile → Devices has **Start Brewhouse with Windows** (on the laptop), so the laptop comes back by itself after a restart or an update, started out of the way. Set the lid to do nothing in Windows power settings, or closing it will put the laptop to sleep.

## Restart from your phone

A phone paired with full access has **Restart Brewhouse** at the bottom of its home screen; tap it twice. It refuses while an AI is working or a local server is running in a terminal. If Brewhouse fails to come back, it has to be opened on the PC.

## Files named in replies

When a reply names a file the open project has, the name is highlighted; press it to open the file in the editor, at the line if the reply gives one, such as `src/app.js:12`. A name that matches no file is left as plain text. A full path outside the project still opens through Windows. The phone page has no editor, so it shows names as before.

## Search in files

**Ctrl+Shift+F** opens a search of the project's files beside the editor, without minding capitals. Press a result to open the file at that line. Downloaded packages, built folders (`dist`, `build`, `out`, `coverage`, `.next`), binary files and files over 1 MB are left out, and a long list is cut at 200 matches.

## Notifications and power on another computer

In the browser, turn on **View → Notifications on this computer** to get a pop-up when an AI replies, fails or waits for you, unless you are looking at that chat. The page must stay open, though it can be in the background. The top right shows the laptop's battery and whether it is plugged in, and notifies you if it is unplugged.

## Naming a barista

In the editor's file list, a folder opens or closes with one click; click a file to select it and double-click to open it. Ctrl and Shift select several, dragging moves them into a folder, and the arrow keys, F2, Delete and Ctrl+C, X and V work as in File Explorer. Ctrl+Z takes back the last rename, move, delete, paste or new item. Right-click empty space or an item for New file and New folder. Right-click a file or folder there to open it, show it in File Explorer, cut, copy, paste, copy its path, rename it, delete it to the Recycle Bin, or see its properties. Cut and copy use the Windows clipboard, so they work with File Explorer too. A browser on another computer only gets Open and the copy path choices.

Drag documents or pictures onto the window to attach them to your message.

Start a message with **@Latte**, **@Mocha** or **@Matcha** to send it to that one. If a reply is running, the message waits for it first. A name further into the message is only coloured.

## Background work

If Latte leaves a job running after replying, the chat shows what it is waiting on, with a timer and **Stop**. The reply that follows the job is added to the chat by itself. The job belongs to Latte's window, so switching to another chat in the same project, or changing Latte's settings, ends it, and the chat says so.

## Preferences

Profile → **Preferences** holds what every AI should follow in every project. Write in your own words, and pick answer styles, rules and routines beside it. Everything picked starts off, can be reworded with **Edit**, and is sent in front of your writing. You can make your own cards too. The examples on the cards are written in advance, not real replies.

## Defaults

Profile → **Defaults** sets what every new chat starts with: who answers first, each AI's model and effort, whether Latte may use helper agents, and whether it starts on Auto (off unless you turn it on, after a confirmation). "Same as last chat" carries over your last choice. Chats you already have are not changed.

## Links in chat

**Ctrl+click** a web address in a message to open it in your browser; hovering shows where it goes. **Shift+click** copies the address, to paste into another browser. Claude artifact links still open with a plain click. Only `http` and `https` addresses are links. From another computer, a `localhost` address means that computer, not the laptop: use the Network address your dev server prints (run it with `--host`).

## GitHub

The top of the side panel says which repository and branch the open project is on, how many changes are not committed or not uploaded, which GitHub account it uses and the name your commits carry. The phone shows the same line on a project's screen. It only appears for a folder you trust.

Profile → **GitHub** lists the accounts signed in on this PC, with **Add account** (GitHub's own window) and **Remove**. Under them are your projects, grouped by account: open one to set its account, repository address and commit name and email, for that project only. Git and its Credential Manager do the signing in, so Brewhouse never sees a password or token. Nothing is uploaded from here; use `git push` in a terminal. Adding and removing accounts is done on the PC itself, not from a browser.

## Your phone

Profile → **Devices** serves a small page from your PC for your own phone, over [Tailscale](https://tailscale.com). Turn it on, open the address shown on your phone, and pair it with the one-time code. Before making a code, Windows asks for your Windows Hello PIN, fingerprint, face or password; Brewhouse only learns whether it passed. This needs Windows Hello set up. From the phone you can read chats, use a project's board (add and move cards, not delete them), start a new task, reply, stop a reply, and approve or deny a request after seeing it in full. It cannot trust a folder, turn on Auto or unlock one. Phone messages skip the cold-cache warning.

- Off until you turn it on. It listens only on the Tailscale address, never your Wi-Fi or the internet.
- With **HTTPS Certificates** on in the Tailscale admin console, the page is served securely and Chrome can install it as an app. That certificate puts your PC's Tailscale name on a public log.
- **Notifications** (secure address only): tap *Turn on notifications* on the phone's home screen. You are told when an AI is waiting for you or has replied, unless you are at the PC looking at that project. They travel through your phone browser's push service (Google's for Chrome), encrypted, and carry only the project's name and which AI.
- A phone stays paired until you remove it. Only a hash of its key is saved.
- Account names and settings are not sent. The ring at the top of a chat shows how much of each usage limit is used; for this the PC asks each account (no message is sent), at most every ten minutes while you look. The phone's home screen shows Latte, Mocha and Matcha with how much each has used (tap one for all limits), anything waiting for you, your recent projects, and each side-bar group as icons. The bar at the bottom has New task and Board; notifications, the whole window and restarting are under **⋯**. A picture you attach on the phone shows as a thumbnail before you send it; tap it to see it full screen. A paired phone can open the pictures that appear in a chat and your project logos, and no other files.
- The PC is kept awake while it is on. Brewhouse has to be open.

## Manual and Auto

Claude starts each chat as **Manual** and asks before changing things, unless you set new chats to start on Auto in Defaults. **Auto** runs many actions without asking. It does not affect Codex.

## The folder lock

- Saved before an AI starts.
- Released only when the helper reports that its Windows job is empty.
- Otherwise it stays, including after the app closes or crashes, until you use **Manual unlock**.
- An empty job does not prove every process stopped: services and scheduled tasks can run outside it. Other editors and terminals are not blocked.

## Shortcuts

| Keys | Does |
|---|---|
| Ctrl+O / Ctrl+Q / Ctrl+N | Open folder / quick chat / new chat |
| Ctrl+F / Ctrl+G | Search / board |
| Ctrl+S / Ctrl+B | Chat list / side panel |
| Ctrl+D / Ctrl+E | Changes / replay edits |
| Ctrl+T | Type a message |
| Ctrl+Shift+Q | Browser, open and close (Ctrl+L address, Ctrl+R reload) |
| Ctrl+Shift+R | Restart Brewhouse |

## Limits

- One run at a time in each folder.
- Claude runs as an ordinary session in a hidden terminal, with project and local settings only, so your user-level plugins and output style do not apply. Plugin skills can be turned on in your profile.
- Project settings can allow tools without asking. Only trust folders you know.
- The lock is released when Claude finishes although its session stays open; typing in its terminal is not covered.
- Each AI is sent up to about 20,000 characters of chat messages it has not had.
- Codex network and extra-permission requests are declined.
- Chats are saved only on this computer, not encrypted.

## Watching videos

When a reply names a video inside the project (`.mp4`, `.m4v`, `.webm` or `.mov`), it can be watched under that reply, on the laptop, the phone and a browser elsewhere. Pause to pin a comment to a moment, add a comment about the whole video, and send them as one message.

- Only files inside the project folder are offered, up to four for a reply.
- A paired device fetches the video in pieces from the laptop, so watching on mobile data uses that much data.
- A format the browser does not know will not play.
