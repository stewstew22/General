# Juntos

An iPhone widget for two people in two countries: days together, miles apart, the countdown to the next visit, and love notes that disappear.

- A note arrives sealed. Tap the widget, swipe the ink away, read it. Its words are erased from the database as soon as they are revealed.
- "Thinking of you" sends a heart down the line, in the sender's own language.
- Distance uses the city each of you picks. You can also share your current location once, rounded to about 1 km. Nothing tracks you.

iPhone widgets cannot take swipes or typing. So the widget shows, and tapping it opens a web page where you read and write.

## Set up (once, by one of you)

You need a free [Supabase](https://supabase.com) account and this GitHub repository. The other person needs neither.

### 1. Make the database

1. In Supabase, create a new project. Any name and region will do.
2. Open **SQL Editor**, paste all of [`supabase/schema.sql`](supabase/schema.sql), and press **Run**. Supabase may warn that the script changes or removes things. That is expected.
3. Copy two things for later:
   - the **Project URL**, like `https://abcdefgh.supabase.co`
   - the **publishable key**, which starts with `sb_publishable_` (in the project's API key settings)

Never use the key that starts with `sb_secret_`. The page refuses it.

### 2. Put the page online

1. In this repository on GitHub, open **Settings**, then **Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, pick the branch that holds this code, pick the folder **/docs**, and press **Save**.
3. After a minute or two, the page shows its address: `https://<owner>.github.io/<repository>/`.

### 3. Create your space

1. Open that address in Safari on your iPhone and tap **Set up for the first time**.
2. Fill in the URL and key from step 1, your names, where you are from, and the day you got together.
3. You get a private link for the other person. Send it to them only. It is shown once, but you can make a new one in Settings.

## Add the widget (each of you)

1. Install the free app [Scriptable](https://apps.apple.com/app/scriptable/id1405459188).
2. Open your page, tap the settings button at the top right, and set your city.
3. In the same place, tap **Copy widget script**.
4. In Scriptable, tap **+**, paste, name it `Juntos`, and tap **Done**.
5. On the Home Screen, add a Scriptable widget. Hold it, tap **Edit Widget**, and choose `Juntos` as the script.

Small, medium, large and Lock Screen sizes all work. The medium and large ones have a heart button.

## Good to know

- **The widget is not instant.** iOS decides when widgets refresh, usually every 15 minutes or more. There are no push notifications.
- **Treat your link and your widget script like a password.** Anyone who has one can read your notes and write as you. If one leaks, the other person can replace it: Settings, then the new link button.
- **Notes are not end-to-end encrypted.** Whoever owns the Supabase account could look up a note before it is read. After that, only the time it was opened remains.
- **Supabase pauses free projects** after about a week with little activity. It sends an email first, and you can restore the project from its dashboard.
- **This repository can be public.** Your names, dates, notes and keys are never stored in it.

## Change the code

`docs/` is the whole page, with no build step. `docs/widget.js` and `docs/core.js` are joined into the script you paste into Scriptable. If you change them, copy the script again.

Run the tests with Node 22 or later:

```sh
npm i --no-save playwright
npm test
```

The database and two-phone tests also need Docker. They are skipped without it.

The paintings were made with Higgsfield. If you replace one, raise the number in `picture()` in `docs/widget.js`, so widgets download it again.

Fonts are [Fredoka](docs/fonts/LICENSE-fredoka) and [Caveat](docs/fonts/LICENSE-caveat), both under the SIL Open Font License.
