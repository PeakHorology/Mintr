# App Store check: Mintr for iPad and Mac

I went through Mintr as if we were sending it to Apple tomorrow. This page has three parts:

1. **Decisions for you.** These are things I didn't want to decide alone.
2. **What I fixed.**
3. **What's left for submission day.**

Nothing is committed and nothing has been built. The fixes reach the iPad and Mac next time you ask me for a zip.

---

## 1. Decisions for you

### A. "Better (AI)" in Trace from photo — **hidden in the app for now**

**The problem.** The first time someone picks Better (AI), Mintr downloads the tracer's program code from the internet (about 30 MB, from jsDelivr and Hugging Face). Apple's rule 2.5.2 says an app may only run code it shipped with. Of everything I found, this is the one most likely to get Mintr rejected.

**What I did.** In the iPad and Mac app, Trace from photo now offers only the Simple tracer. The browser and Windows versions are unchanged.

**Your options:**
- **Keep it hidden in the app** (my pick for the first submission). Simple tracing still works well, and there's nothing for Apple to question.
- **Ship the tracer's code inside the app** and download only the AI "brain" (the model file). Apple generally allows model files because they are data, not code. The app grows by a few MB. It needs a test on your iPad.
- **Ship everything inside the app**, including the model, with no download at all. The app grows by about 30 MB.

### B. Middle-mouse drag on the Mac

**The problem.** The middle-button fix that just started working reads the mouse through a Mac system feature that iPad apps don't normally use. It's a public Mac feature, not a hidden one, so the risk is low. But Apple's automated check sometimes flags this kind of thing.

**Your options:**
- **Keep it** (my pick). If Apple objects, we switch to plan two and resubmit.
- **Switch now** to Apple's game-controller mouse support, which is made for iPad apps. It does the same job, but it needs another round of testing on your Mac.
- **Drop middle-drag on the Mac.** ⌘-drag still moves the view.

### C. The GPL licence and the App Store

**The problem.** Mintr is released under the GPL-3.0 licence. The App Store's terms are known to clash with the GPL. That only matters if someone *else* owns part of Mintr's code under the GPL. If PeakHorologyLLC wrote and owns all of it, you can put your own app on the App Store.

**Two smaller points:**
- The OpenCascade engine is under a lighter licence (LGPL) with an exception that is usually fine.
- The "Source code offer" shown in About is written for the Windows installer. It mentions PeakCAD.exe and the installer.

**Your decision:**
- Confirm that all of Mintr's code is yours.
- Tell me whether you want a short iPad/Mac version of the source offer. I can write one.
- For full certainty, a quick check with a lawyer is worth it.

### D. The name "Mintr Pro"

**The problem.** Apple's reviewers see "Pro" and look for a purchase. Mintr has none, because Pro is free.

**What I did.** The "Under construction… coming soon" note under the Pro switch is now hidden in the app, because Apple rejects apps that show unfinished parts. The switch itself stays.

**Your options:**
- **Keep the name and explain it in the review notes** (my pick). I've drafted the notes below.
- **Rename it in the app** to something like "Advanced tools".

### E. The privacy policy needs a public web page

**The problem.** Apple requires a privacy policy link in the App Store listing. Mintr had no privacy policy at all.

**What I did.**
- Wrote one in plain English: [legal/PRIVACY.txt](../legal/PRIVACY.txt).
- It now shows in the app under Settings → About → **Privacy**.

**What it says:**
- No accounts, no tracking, no analytics.
- Designs stay on your device or in your own iCloud Drive.
- Photos are worked on inside Mintr and never uploaded.
- The feedback form sends your email and note through Formspree, only so we can reply.

**Your decision:**
- Read it and tell me if anything is wrong.
- Say yes to adding it as a page on mintr3d.com (for example mintr3d.com/privacy), so Apple has a link. That site is public, so I'll show you the page before saving.

### F. Encryption question

**The question.** Apple asks every app whether it uses encryption. Mintr's locked designs and folders use the iPad's and Mac's own built-in encryption to protect *your own files*. That kind of use is exempt.

**What I did.** I set the app's answer to "no non-exempt encryption", so Apple stops asking at every upload.

**Your decision:** confirm that's right. If you'd rather be extra careful, the alternative is filling in Apple's short export form once.

---

## 2. What I fixed

### App settings and Apple paperwork
- **Camera permission note added.** Picking a picture on an iPad offers "Take Photo". Without this note, the app crashes the moment someone taps it. The note reads: "Mintr uses the camera only when you choose Take Photo…"
- **Privacy manifest added** (required by Apple since 2024). It says Mintr does no tracking and that the feedback form collects an email and a note, used only to reply. It also gives the required reason Mintr reads file dates (iCloud sync).
- **Encryption answer** set (see F).
- **Mac App Store category** set to Graphics & Design.
- **Licence notices now list Capacitor**, the framework the iPad and Mac app is built on. Its licence requires that.

### Things in the app that could look broken or out of place to a reviewer
- **Settings → Updates** in the app now leaves out notes about other versions: the Windows app, the browser version, slicers, laser apps, the old PeakCAD name, Ctrl shortcuts, and "tells you when a new version is ready". Apple rejects apps that talk about self-updating or other platforms.
- **Export:** the "Open in slicer" button, its caption and "Change slicer" are hidden in the app, since there's no slicer to open there. The download buttons stay.
- **Full screen button** hidden in the iPad app. It did nothing there, since the app already fills the screen.
- **Help → "Add the saved crash report"** hidden in the app. Only the Windows app saves crash reports, so the button always said "none saved".
- **Feedback thank-you** said "PeakCAD received your note". It now says Mintr.
- **About** on the Mac no longer talks about "the desktop app's install folder", and it credits Capacitor instead of Electron in the app.
- **Sage search** could open the hidden Download folder and AI assistant settings in the app. Those pages now stay hidden even then.
- **Engine error** that told people to run a developer command now reads in plain English: close Mintr and open it again.
- **On the Mac**, tips now say ⌘ and Option instead of Ctrl and Alt.

### Under the hood
- A background check for the AI assistant link ran every 2 seconds in the app for no reason. It's now off in the app.
- The Mac's middle-button watcher rests while the mouse is outside Mintr, so it uses nothing in the background.

---

## 3. What's left for submission day

These happen in App Store Connect, Apple's website. I can walk you through each one.

- **Privacy policy link** (see E) and a **support link**, for example mintr3d.com or a contact page.
- **App Privacy answers:**
  - Data collected: email address and other user content (the feedback note).
  - It's linked to the person, used for app functionality, and not used for tracking.
  - Nothing else is collected.
- **Age rating questionnaire:** Mintr has no objectionable content, so expect 4+.
- **Screenshots:** 13-inch iPad required. Mac screenshots are optional for a "Designed for iPad" app.
- **Mac availability:** leave "Make this app available on Mac" turned on.
- **Review notes**, ready to paste:
  > Mintr is a free 3D design app for 3D printing and laser cutting. There is no account or sign-in; everything works offline. "Mintr Pro" in Settings is a free switch that shows advanced tools to experienced users. It is not a purchase and unlocks nothing paid. Designs sync between iPad and Mac through the user's own iCloud Drive. The feedback form in Settings → Help sends the user's email and note to us through Formspree so we can reply.
- **Version:** the app says 1.4.2, build 2. Each upload to Apple needs a higher build number. I'll bump it when we build for real.

### Smaller things I noticed but left alone
- Laser and printer settings name brands like xTool, Glowforge and LightBurn as "works with". That's fine in the app. Just keep other companies' names out of the App Store description and keywords.
- On an iPad with a keyboard, the shortcut list shows Ctrl. Ctrl works on iPad keyboards too, so it isn't wrong.
- Sage's Full screen guide still mentions F11. You can only reach it by searching in Sage, so it's harmless.
