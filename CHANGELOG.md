# Changelog

## 1.5.2 (beta) - 2026-12-24

- Weekly reminder for people without a 7ZONE account: a small card with one line per week. "Not now" closes it, and people with an account never see it.

## 1.5.1 (beta) - 2026-12-23

- Processor temperature: turn on the reader in PC health by clicking Turn on. It is optional and off by default.
- The reader installs PawnIO, a signed, open source driver. Windows asks for your permission once, and the Remove button takes it all away.
- Memory temperature too, if your sticks have a sensor. If they do not, Whisk tells you.
- Without the reader, Whisk also reads from Core Temp and MSI Afterburner, besides HWiNFO and LibreHardwareMonitor, while one of them is open.

## 1.4.1 (beta) - 2026-12-23

- "Select all" in each list of Your files. With copies, one of each file always stays.
- Your files shows the drive and the whole path of each file, with its folder standing out.
- Disk health: Good, Caution or Bad, with SSD life, hours of use and bad sectors on hard disks. Disks connected by USB may not report it.
- A notice when a disk shows signs of failing. You can turn it off in PC health.
- Fixed: the temperature of SATA SSDs did not show.
- Summary: the text now says the history also goes in the locked copy of your 7ZONE account.

## 1.4.0 (beta) - 2026-12-23

- Disk cleaning redone: Whisk now looks inside every subfolder of the temp folder. Before, one recent file made it skip a whole folder. The list always shows before anything is deleted.
- Temp files unused for 1 hour can now be cleaned. Before, it was 1 day. Files in use, folders of open programs and work files stay.
- Aggressive mode for the disk: temp files idle for 10 minutes, plus browser and program caches, thumbnails and error reports. Your passwords, sign-ins and bookmarks stay. Off by default.
- Clean by itself: once a day, with the PC idle, deletes temp files nobody used for 2 days. Off by default; turn it on in the Cleanup tab.
- Your files: finds large files, old downloads, copies and leftovers of uninstalled programs. You choose, and what you pick goes to the Recycle Bin.
- PC health tab: processor, video card and memory use, with up to 1 year of history, and temperatures. Each part has its own notice when it gets too hot. Processor and memory temperatures only show with HWiNFO or LibreHardwareMonitor open.
- Memory: with Aggressive on, the "Free memory" button also takes the program in use. Games, recordings, live streams and rendering are left out.
- New button to clean the Windows cache, shown with Aggressive on. Windows asks for permission each time.
- After updating, the app deletes the installer it downloaded.

## 1.3.0 (beta) - 2026-12-22

- The "Free memory" button got smarter: it takes what is idle, even forgotten browser tabs, and shows only what was still free after 1 minute.
- Aggressive mode: frees much more and keeps freeing by itself while on. Off by default; turn it on in the Home screen.
- Summary tab: how much was freed in the week, month and year, at what time and from which program. It stays on your PC only.
- Home shows a graph of the memory in the last hours, and each program in the list has Free and Close buttons.
- When a program stops responding, Whisk tells you and asks if you want to wait, close it or open it again. You can turn it off in Settings.
- "Never touch", in Settings: choose programs Whisk never cleans. Games, recording, live streaming and rendering are already left out.

## 1.2.0 (beta) - 2026-12-22

- Game mode: when a game opens in a large window, Whisk frees up memory by itself and stays quiet until the game closes. It comes turned off; turn it on in Settings.
- "Using the most right now" shows the name of the program, like Google Chrome, and joins repeated lines.
- "Send feedback" button in Settings: tell us an idea, a bug or something you liked without leaving the app.
- New installer: one window to install, repair and uninstall, in English or Portuguese. If something goes wrong halfway, the previous version comes back.
- After an update, the app shows what changed.

## 1.1.0 (beta) - 2026-12-22

- 7ZONE account (optional): sign in with a code sent to your email. Your settings and your "Close along" list are saved in your account, locked before they leave your PC.
- Without the account, nothing changes: everything stays on your PC.
- Settings: a new row with our other apps.

## 1.0.2 (beta) - 2026-12-22

- "Open with Windows" shows the right state when it was changed in Task Manager.
- The app code is now checked every time it opens: if it was changed, the app does not start.

## 1.0.1 (beta) - 2026-12-21

- Fixed: a "powerMonitor is not defined" box opened on its own every minute.
- Fixed: "Update by itself" never worked in 1.0.0.
- The message at the bottom no longer goes past the edge of the window.
- The "Updated to" message always appears after an update.

## 1.0.0 (beta) - 2026-12-21

First public version.

- Home: memory and Windows disk side by side, with how much is in use, and the programs using the most memory right now.
- Free memory: asks Windows to give back idle memory. No program is closed, and the program you were in is left alone. It helps when memory is almost full.
- Cleanup: your user's temporary files untouched for more than a day (deleted for good, after you confirm) and the recycle bin (after you confirm). Anything recent, in use or that looks like your work stays.
- Close along (off by default): programs you choose are closed the same way as clicking the X. Never by force.
- Free automatically when memory fills up (off by default): at 75, 85 or 90%, at most every 10 minutes, never with a game or video in full screen, without closing programs.
- Update by itself (on by default, can be turned off): only after the PC has been idle for 2 minutes, and only signed versions.
- English and Portuguese. The installer asks on its first screen and does not need administrator rights. It can also repair, do a clean install and uninstall.
- Explanations when you rest the mouse on something or hold the click.
- Windows 10 and 11, 64-bit.
