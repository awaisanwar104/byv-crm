# BYV CRM v2

Modern lead-and-outreach CRM for Build Your Vision. Static frontend on Netlify, Supabase backend.

## What's new vs v1

- **Leads as the core entity** — each business/person is one record with all their contact info (email, phone, LinkedIn URL, Instagram handle, Facebook URL, website)
- **Touches timeline** — every outreach action on a lead across any channel (LinkedIn DM → email → FB message) appears as a stacked timeline
- **Pipeline (kanban)** — drag leads across stages: New → Contacted → Engaged → Hot → Won / Lost
- **Follow-ups dashboard** — overdue / today / upcoming at a glance
- **Multi-channel per contact** — if you find a business on LinkedIn and later get their email, both live on the same lead record
- **Modern sidebar layout** matching the LeadForge aesthetic

## One-time setup

1. In Supabase SQL Editor, run `supabase-schema-v2.sql` (safe to run — adds `leads` and `touches` tables alongside anything existing).
2. Open `config.js` — Supabase URL and publishable key are already set for your project.
3. Drag the folder into https://app.netlify.com/projects/byv-outreach-crm (Deploys tab).

## Daily use

1. Click **+ Add Lead** → fill business name + whatever channels you have
2. Open a lead → click **+ Log Touch** → record a LinkedIn DM, email, FB message, etc.
3. When you get a reply, change the stage from **new** → **contacted** → **engaged** → **hot**
4. Drag cards around the **Pipeline** view to update stages visually
5. Set **next follow-up** date when you need to circle back
6. Admin sees everyone's data + an **Analytics** page (per-rep + per-channel reply rates)

## Example workflow for your actual use case

> "I find a tyre shop on LinkedIn and want to target them via LinkedIn first, then email later."

1. + Add Lead → `business_name: Mike's Tyres`, `linkedin_url: linkedin.com/company/mikes-tyres`, `source: LinkedIn`, `offer: Blox Buys`, `stage: new`
2. Open the lead → + Log Touch → channel `LinkedIn`, message `"Hey Mike, saw your page..."`, status `sent`, set `next_follow_up` for 3 days later, update stage to `contacted`
3. 3 days later, follow-ups view surfaces it. You scrape their email off LinkedIn → open the lead → paste email into the Email field
4. + Log Touch → channel `Email`, status `sent` — timeline now shows both touches on one lead

That's the full flow — multi-channel, one lead record.
