# Squashtabellen

A web app for our squash evenings. GitHub Pages hosts it, Firebase (free Spark plan) handles sign-in and data.

## Set up (easiest on a computer)

### 1. Firebase
1. Go to https://console.firebase.google.com and create a project. Stay on the Spark plan and skip Analytics.
2. **Authentication > Sign-in method**: enable **Google**, and **Email/Password** as a backup. Leave "Email link" off. Under **Settings > Authorized domains**, add `<your-username>.github.io`.
3. **Firestore Database > Create database**: pick an EU location (it can't be changed later) and start in **production mode**.
4. **Firestore > Rules**: replace everything with the contents of `firestore.rules` and publish.
5. **Firestore > Data**: start a collection called `members`. Document ID = your email in lowercase. Add the field `admin`, type boolean, value `true`. This makes you admin.
6. **Project settings > General > Your apps**: add a web app and copy `apiKey`, `authDomain`, `projectId` and `appId` into `config.js`.

The menu names may differ slightly if Firebase has changed its console.

### 2. GitHub
1. Create a repository and upload all files in this folder to its root. On a free GitHub account it must be public for Pages to work.
2. **Settings > Pages**: deploy from the `main` branch, folder `/ (root)`.
3. The app appears at `https://<your-username>.github.io/<repo>/` after a minute or so.

Never upload `squash-import-2026.json` to the repository. It holds your real results.

### 3. First start
1. Open the app, choose **Logga in med Google** with the email from step 1.5. Without a Google account: choose **Skapa konto** and confirm the email through the link you get.
2. **Mer > Importera**: choose `squash-import-2026.json`.
3. **Mer > Vilka får logga in**: add your friends' emails and send them the app link.

### 4. On the phone
- iPhone: open the link in Safari, then Share > Add to Home Screen.
- Android: open the link in Chrome, then menu > Add to Home screen.

## Good to know
- `config.js` is not secret. The rules in `firestore.rules` protect the data: only confirmed emails on your list get in.
- Seasons are automatic: January to June is VT, July to December is HT.
- Only admins change players and access. Everyone on the list can add, change and delete evenings and purchases.
- The free plan has no automatic backups. An admin can download one with **Mer > Exportera** and read it back with **Mer > Importera**. The file holds real names and results, so never upload it here.
