# KINDRED prototype

A React + Vite single-page prototype for privacy-preserving, community-driven public-event assistance.

## Run locally

1. Install Node.js (18+ recommended).
2. Extract this folder.
3. In the folder, run:

```bash
npm install
npm run dev
```

4. Open the local URL printed by Vite.

## Interfaces

- Citizen portal: anonymous help requests, zone selection, temporary tokens.
- Volunteer desk: accept and complete requests.
- Safety dashboard: request monitoring, privacy checks, demo rate-limit simulation.
- Kiosk mode: large-button smartphone-free request flow, voice guidance, ticket/print simulation.

## Prototype limitations

- Data is held in React memory and resets on refresh. It is not shared across browsers/devices.
- Rate limiting and anomaly review are demonstration rules, not production-grade abuse prevention.
- Kiosk printing uses the browser print dialog; a real kiosk requires a connected printer.
- No authentication, backend, production security, emergency dispatch, or real volunteer verification is implemented.
- No GPS API is used by this prototype.

## Suggested next step

Connect the request state to Supabase (database + realtime), then add role-based authentication for volunteer/admin accounts before any real-world pilot.
