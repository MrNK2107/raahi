# Raahi

**A voice co-pilot for gig delivery riders.** Raahi reads every delivery app on the rider's phone and talks through the earphone: take or skip for each order, earnings after fuel, which bonus is still reachable, where to wait. After an accident it keeps a sealed record. When a payout comes up short, it finds the missing orders.

Built for **Build for Bharat** (Scaler x Wispr Flow), Round 2.

**Live app:** https://mrnk2107.github.io/raahi/ (open it on a phone) · **Demo video:** https://youtu.be/9Z4795EDN5U · **Pitch deck:** [docs/Raahi_Pitch_Deck.pdf](docs/Raahi_Pitch_Deck.pdf)

![Raahi on a phone: take it, skip it, sealed accident record, payout short](docs/screens.jpg)

## The problem

India has about 77 lakh gig workers today, and NITI Aayog projects 2.35 crore by 2030. Most of them deliver food and groceries on two-wheelers. A typical rider:

- runs two or three platform apps at once, and has **15 to 30 seconds** to judge each order offer **while riding**
- can't see the real value of an order. A ₹38 drop into a quiet area means riding back empty, and fuel comes out of the rider's pocket
- has incentive targets buried in each app ("4 more orders by 3 PM for ₹250") and can't tell which are still reachable
- has no record of their own. After an accident, or when a weekly payout is short, it is the rider's word against the platform's

Every one of these happens on a moving bike. A chatbot can't help, because the rider can't type, and the data lives inside other apps, in real time.

## What Raahi does

| Rider says (Hindi, Hinglish or English) | Raahi |
|---|---|
| *(an order offer appears)* | Announces it unprompted: "FeastGo order. 38 rupees, Velachery, 5.9 km. **Skip it.** Velachery is quiet right now, you ride 3.5 km back empty. 23 rupees an hour after fuel." |
| "haan, le lo" / "take it" | With **voice accept** turned on, taps Accept in the platform app for the rider. It is off by default; normally the rider taps |
| "chhod do" / "skip" | Rejects the offer |
| "aaj kitna hua" / "how much today" | Total across all apps, minus fuel, rupees per hour |
| "bonus kitna door" | Which incentives are still reachable in time and which to drop |
| "kahan jaun" / "where should I go" | Best zone to wait in right now: demand, surge, distance |
| "accident hua" | Opens a **tamper-evident record** (SHA-256 hash chain) with time, place, active order and the rider's spoken account. Alerts the emergency contact and drafts the insurance claim |
| "payout kam aaya" | Compares the platform's settlement with Raahi's own delivery record, lists the unpaid orders and drafts the complaint |

The verdict is not a guess. For each offer Raahi works out trip km plus the **empty ride back** from a quiet drop zone, fuel at the rider's own ₹/km, wait and handover time, **surge**, and the **per-order share of a reachable bonus**. It compares the result with the rider's own ₹/hour target. The "Under the hood" view shows the full calculation for every offer.

## Run it

```bash
docker compose up --build
```

Open **http://localhost:3000** on a phone or a desktop browser. No API keys, accounts or network calls. **The rider never taps to talk:** after every announcement the mic opens by itself for 8 seconds, then closes if the rider stays quiet (a setting; tapping the mic or pressing Space also works). Voice input uses the browser's speech recognition (Chrome or Edge); you can also tap the suggestion chips or type what the rider says.

- On a **phone**, Raahi fills the screen and platform offers pop over it, like Android heads-up notifications. The bottom bar switches between **Raahi**, the simulated **Platform apps** and **Under the hood**. You can install it to the home screen as a PWA.
- On a **desktop**, all three views are side by side.
- Press **Next event ▸** to play the lunch shift: a bonus, a surge, three offers, a delivery and a payout.
- To try voice accept, turn it on in **Settings**, or open `/?voiceAccept=1`.

Without Docker, serve the `public/` folder with any static server (`npx serve public`, or `python -m http.server -d public 3000`).

## Tests

```bash
npm test
```

There are 14 tests on Node's built-in runner, with no dependencies. They cover the notification parser, the offer verdicts (empty return, reachable and unreachable bonus, surge), earnings, payout reconciliation, Hindi, Hinglish and English command recognition, and the tamper checks on incident records (edit, removal, reordering, header change).

## How it works

```
platform apps ──notifications / offer screen text──▶ monitor.js (parse) ──▶ engine.js (decide)
      ▲                                                                       │
      └──── tap Accept (accessibility, opt-in) ◀── commands.js ◀── speech ◀───┤
                                                                              ▼
                                             lines.js (Hindi / English) ──▶ speech out
                                             record.js (hash-chained incident record)
```

| File | Role |
|---|---|
| `public/js/monitor.js` | Turns platform notification text into events: offer, delivered, incentive, surge, payout |
| `public/js/engine.js` | Pure decision logic: offer verdict, return leg, earnings, incentives, best zone, payout reconciliation, dispute letter |
| `public/js/zones.js` | South Chennai zones with hourly demand curves |
| `public/js/commands.js` | Intent recognition for Hindi (Devanagari), Hinglish and English |
| `public/js/lines.js` | Everything Raahi says, in English and Hindi |
| `public/js/record.js` | Hash-chained incident record, export and verification |
| `public/js/voice.js` | Speech recognition, speech synthesis, audio cues |
| `public/js/shift.js` | The demo lunch shift and the fictional platforms |

### Real vs simulated

**Real:** the parsing, every decision, the voice in and out, the voice-accept tap on the platform's button, the sealed accident record and its verification, payout reconciliation and the complaint draft.

**Simulated:** the platforms. **FeastGo and SwiftCart are fictional.** The simulator posts the same kind of notifications and offer screens that delivery apps do, and Raahi reads them as plain text. The emergency SMS and the insurance claim are shown as prepared drafts.

### On a real phone

Android gives Raahi the same plain text through two permissions the rider grants: **NotificationListenerService** for notifications, and an **AccessibilityService** that reads the offer screen and, only with voice accept on, taps Accept. The decision engine is pure JavaScript with no DOM, so it runs unchanged on the phone. Raahi works in read mode, needs no platform API and no partnership, and keeps the rider's data on the phone.

## Roadmap

- Native Android build with the notification listener, accessibility service and headset-button push-to-talk
- Tamil, Telugu and Kannada voices
- Demand learned from the rider's own order history instead of fixed zone curves
- Shared incident records and payout disputes through rider unions (IFAT, TGPWU)

## License

MIT
