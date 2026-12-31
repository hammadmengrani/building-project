# Apna Ghar Studio

## Routes

- `/` — public portfolio, services and Get started links.
- `/pricing` — current project limits: Free (3), Pro (20) and Business (unlimited). Paid prices and checkout are not configured.
- `/studio` — account sign-in/sign-up followed by the design workspace.

## Local development

```bash
npm install
npm run dev
```

Open http://localhost:3000. The studio APIs and account storage must be running
for sign-in, design generation and saved projects. No database container or
database server is configured by this UI update.

Run `npm run lint` and `npm run build` to validate changes.
