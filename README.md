# Chronological Blog

This project was built on Grok Build.

It is a private chronological journal. Entries stay on this computer, newest first, with the time they were published.

## Run

```bash
npm install
npm start
```

The site runs at http://127.0.0.1:4317.

Entries are stored in MongoDB when `MONGODB_URI` is set, or when MongoDB is already running on this computer at `mongodb://127.0.0.1:27017`. Otherwise they stay in `data/posts.json`. Set `MONGODB_DB` to choose the database name. It defaults to `journal`.

## Deploy

Vercel can host this on its free plan. Heroku can run the same Node server, on a paid dyno. Set `MONGODB_URI` in the host's environment before deploying. The log has no login, so anyone with the address can read and change entries.

`Procfile` is the Heroku start command. `vercel.json` sends picture requests through the API, and `api/[...path].js` is the Vercel function.

## Covers

Find a cover searches [Open Library](https://openlibrary.org/) with the first line of a new entry and attaches that book's cover image.
