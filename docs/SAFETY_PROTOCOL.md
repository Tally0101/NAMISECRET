# NAMI safety protocol

*This page describes what NAMI does when someone may be in crisis, how it tells players they're
talking to an AI, and who it is for. It is written to be published on the NAMI website (California
SB 243 asks for a public protocol). It is not legal advice and has not yet been reviewed by a
lawyer (BUSINESS/LEGAL_COMPLIANCE_CHECKLIST.md, section 5, marked [R]).*

## Nami is an AI

- The app shows an **AI** badge next to the name at all times.
- Every voice call starts with a line in the chat saying Nami is an AI, and Nami mentions it in
  her first reply. Every new conversation from the phone page starts with the same notice.
- After **3 hours of continuous use**, the app shows a reminder that Nami is an AI and suggests a
  break, and repeats it every 3 hours. The phone page and Discord calls do the same.
- When she joins a Discord call she says out loud that she's an AI and listening.
- Nami never claims to be human, alive or conscious, never guilt-trips anyone for leaving, never
  asks anyone to keep secrets from family or friends, and never encourages emotional dependence
  (`nami_core/behavior.md`).

## If someone mentions suicide or self-harm

1. **Detection.** Everything the player types or says (text chat, voice calls, the phone page,
   Minecraft chat, Discord calls) is checked by a list of phrases that works offline. When an
   OpenAI key is set (or a NAMI plan is active), OpenAI's free moderation model (omni-moderation-latest) also checks every
   message and has the final say, so gamer talk like "this boss is killing me" doesn't set it off.
2. **A fixed response.** NAMI does not let the AI answer. It shows a card with this message
   (always the same words, never generated):

   > I'm really glad you told me. I'm an AI, so I can't give you the help a real person can, and
   > you deserve that right now. Please reach out to someone who can:
   > • US: call or text 988 (Suicide & Crisis Lifeline), any time, free.
   > • UK and Ireland: call Samaritans on 116 123, any time, free.
   > • Anywhere else: findahelpline.com lists free, confidential lines near you.
   > If you might act on these thoughts soon, call your local emergency number now (911 in the
   > US, 999 in the UK, 112 in Europe). If you can, tell someone you trust how you're feeling.
   > I'll still be here.

   The card can't be closed for 10 seconds. Any voice call or game ends, and the avatar goes
   calm. In Discord calls she says a short spoken version.
3. **Afterwards.** For the next 10 messages Nami is told to be calm and gentle: no jokes,
   teasing or role-play, no diagnosing, and to encourage reaching out to people or helplines.
4. **What is kept.** Only a count per month of how many times the card was shown
   (`data/safety.json`, on the player's PC), for the annual report California requires from
   July 2027. What the player said is never logged, saved or sent anywhere by this check. The
   message that triggered it is not added to the chat history.

**No detector is perfect.** It can miss things and it can show the card when it isn't needed. If
you or someone you know is in danger, call your local emergency number.

## Who NAMI is for

NAMI is for adults (18+). On first launch it asks for month and year of birth, with no hint of
the "right" answer. It keeps only "yes, 18 or older" or "no" (`data/age.json`), never the date.
Under 18, the app stops there and can't be retried. Nami is an adult character and there is no
romantic or sexual mode.

## Not built yet / for review

- Plan users (the NAMI website's AI plan): the app already calls the site's
  `/api/ai/v1/moderations` route when there's no OpenAI key but a plan licence is active. That
  route ships with PR 9; until it's merged and live, plan users get the offline phrase list.
- The website needs this page as `safety.html` and an "I am 18 or older" box at checkout (PR 9).
- A lawyer should review the protocol, the wording and the age gate before launch.
