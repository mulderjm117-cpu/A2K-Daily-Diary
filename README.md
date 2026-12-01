# Daily Diary

The **Contract Daily Diary** (QUA-CG-TMP-125) as a phone/computer app, so each day's diary is filled in on screen instead of on paper. Same look as the Asphalt2000 Work Log (emerald theme, dark mode, installable).

## How it works

- **Log in** with your name and PIN. The very first account created becomes the admin; after that people sign up themselves (turn this off with `allow_signup: false` in `config/layout.yaml`) or an admin adds them.
- **My diary** opens today's diary. Fill in the sections from the paper form: Contract, Weather, Plant, Personnel on site, Materials delivered, SHE, Work in progress and Remarks. Tables grow with **+ Add row**. In **Materials delivered**, each row has its own **Unit** drop-down (m², m³ / cubes, tons, kg, litres…). Pick **+ Other unit…** to type one that isn't listed; it's then saved and offered to everyone in every Unit drop-down. Use ‹ › or the date box to fill in an earlier day (future days aren't allowed).
- **Saves automatically** a moment after you type ("Saved 10:03"), so nothing is lost if the phone locks.
- **Copy from my last diary:** an empty day offers to copy the contract details, plant and personnel from your previous diary (they rarely change day to day). Plant "Working?" is left blank so it gets confirmed for the new day.
- **Submit diary** signs it off as an accurate record (the Construction Manager signature, with your name and the date) and locks it. Required boxes (Contract) must be filled in first.
- **My diaries / All diaries:** users see their own diaries; admins see everyone's, filtered by person, dates and status (Draft / Submitted), with plant, people, activities and SHE counts at a glance.
- **Admins** can **Reopen** a submitted diary so its author can correct it, or delete it. **Manage users** adds users, resets PINs, makes/removes admins and removes/restores users (their diaries are kept). Client signatures are handled outside the app.
- **Print / Export ▾** offers two choices: **Print / Save as PDF** (laid out like the paper form, A4 landscape, ending with signature boxes for the Construction Manager and the Client: name, signature and date, to sign by hand) or **Download Excel (.xlsx)** (the same diary as a spreadsheet).
- **Switch apps:** the top bar shows **Work Log ›** next to the title; tap it to open the Asphalt2000 Work Log in the same tab (set in `config/layout.yaml` → `linked_app`).
- **Share (admins):** the Share button in the top bar opens the phone's share menu, or copies the app's link on a computer.

## Changing the form

Everything on the form comes from **`config/diary.yaml`**: add, remove, rename or reorder sections and boxes, make a box required, change a table's starting rows, or choose which sections "Copy from my last diary" copies. The file explains every option at the top. The look (colours, title, top-bar buttons) is in **`config/layout.yaml`**.

## Trying it on this computer

```
npm install
npm run dev      # http://localhost:8888, with its own local database in .local-db/
```

## How it's built

- `public/` the app (HTML, CSS, JavaScript), `netlify/functions/` the API, `netlify/database/migrations/` the tables.
- Hosted the same way as the Work Log: **Netlify** (Functions + Netlify Database), deploying automatically from GitHub. Not set up yet: it needs a GitHub repository and a Netlify site with a `SECRET_KEY` environment variable.
