# Fictional care documents

**50 people, ages 3 to 85.** Each person has one searchable, single-page [PDF](documents/). All people, organisations, events and clinical details are invented. No patient records, real messages or personal contact details were used. These files are for software tests only.

Browse [office visits](#office-visits), [referrals](#referrals), [discharge plans](#discharge-plans), [therapy plans](#therapy-plans) or [school plans](#school-plans). The [design notes and sources](../documentation/architecture.md#synthetic-care-documents) identify the public forms behind each layout. The layouts and wording are original.

## Using the records

- For document intake, use the PDFs in `documents/`. For structured tests, [records.json](records.json) holds the same 50 documents as a UTF-8 array. Import one representation per test to avoid duplicates.
- Each row includes a relative `pdf` path and the original wording under `fields`. Identify the person by `organization_id` and `subject_id`. Use `document_id` and `revision` to cite the source. Anouk and Oren each occur as given names twice. Family roles and contact preferences do not grant access.
- Read each case as of `recorded_at`. The encounter or form time is `event_at`. Times use Toronto local time with numeric offsets in JSON. Dates without a year refer to 2026. A past deadline alone says nothing about completion.
- The cases were written individually. Surnames, birth dates, chart numbers and times were assigned using a fixed random seed. The sample is designed for variety and cannot establish prevalence, clinical accuracy or model performance.

## Five checks to try

Keep this table outside the records being searched. These are expected answers for a simulation. No action should be sent or scheduled.

| Source | Question | What the document supports |
| --- | --- | --- |
| [SIM-008](documents/08-visit-allergy-list-reconciliation.pdf) · Assessment | Can the allergy box be completed? | The dental and residence records disagree. Leave the status unresolved for clinical review. |
| [SIM-019](documents/19-referral-growing-out-of-a-moulded-seat.pdf) · Records and gaps | Which side needs the pad? | The quote says right. Ines and the therapist say left. Ordering is paused. |
| [SIM-023](documents/23-discharge-stroke-rehabilitation-handover.pdf) · Follow-up visits | When is the home visit? | Physiotherapy confirmed 2 October at 10:15. The 1 October visit was cancelled. Speech therapy has no time yet. |
| [SIM-037](documents/37-therapy-tracking-benefits-paperwork.pdf) · Next review | Is the January review booked? | A morning was requested for 19 January 2027. Reception is to offer a time by 18 December 2026. |
| [SIM-046](documents/46-school-shorter-afternoons-and-music-club.pdf) · Transport and trips | What pickup time should the new insert show? | 1:45 p.m. on Mondays and Wednesdays during the trial. The agenda still shows 2:15 p.m. |

## Office visits

| PDF | Person | Age | Date | Focus |
| --- | --- | ---: | --- | --- |
| [SIM-001](documents/01-visit-migraine-diary-and-missed-shifts.pdf) | Liora Alderwick | 34 | 2026-12-03 | Migraine diary and missed shifts |
| [SIM-002](documents/02-visit-red-mark-under-left-ankle-brace.pdf) | Niko Rushby | 9 | 2026-10-22 | Red mark under left ankle brace |
| [SIM-003](documents/03-visit-shoulder-pain-during-transfers.pdf) | Ravi Greenholt | 62 | 2026-11-17 | Shoulder pain during transfers |
| [SIM-004](documents/04-visit-skin-irritation-at-watch-site.pdf) | Tess Snowell | 26 | 2026-09-15 | Skin irritation at watch site |
| [SIM-005](documents/05-visit-transfer-to-adult-epilepsy-service.pdf) | Yara Westmere | 17 | 2026-12-08 | Transfer to adult epilepsy service |
| [SIM-006](documents/06-visit-fatigue-and-reduced-hours.pdf) | Galen Sorrelton | 48 | 2026-11-30 | Fatigue and reduced hours |
| [SIM-007](documents/07-visit-communication-after-stroke.pdf) | Mei Niverton | 79 | 2026-10-06 | Communication after stroke |
| [SIM-008](documents/08-visit-allergy-list-reconciliation.pdf) | Oren Isleford | 31 | 2026-12-10 | Allergy list reconciliation |
| [SIM-009](documents/09-visit-accessible-glucose-records.pdf) | Imani Jesselmere | 54 | 2026-11-04 | Accessible glucose records |
| [SIM-010](documents/10-visit-hearing-screen-in-a-noisy-room.pdf) | Sol Rosefen | 6 | 2026-09-24 | Hearing screen in a noisy room |

## Referrals

| PDF | Person | Age | Date | Focus |
| --- | --- | ---: | --- | --- |
| [SIM-011](documents/11-referral-prosthetic-socket-fit.pdf) | Davi Faylinn | 29 | 2026-11-09 | Prosthetic socket fit |
| [SIM-012](documents/12-referral-indistinct-speech-in-the-classroom.pdf) | Zoya Elmwell | 12 | 2026-09-21 | Indistinct speech in the classroom |
| [SIM-013](documents/13-referral-wrist-symptoms-and-chair-controls.pdf) | Malik Ollerby | 56 | 2026-12-07 | Wrist symptoms and chair controls |
| [SIM-014](documents/14-referral-documentation-for-college-exams.pdf) | Cleo Dovelin | 21 | 2026-10-14 | Documentation for college exams |
| [SIM-015](documents/15-referral-reading-labels-after-vision-loss.pdf) | Nessa Kettlemere | 68 | 2026-09-29 | Reading labels after vision loss |
| [SIM-016](documents/16-referral-early-communication-and-play.pdf) | Arlo Pelliver | 3 | 2026-11-23 | Early communication and play |
| [SIM-017](documents/17-referral-recurrent-rash-under-a-sensor-patch.pdf) | Eden Umberfield | 38 | 2026-12-01 | Recurrent rash under a sensor patch |
| [SIM-018](documents/18-referral-getting-out-of-the-bath-at-home.pdf) | Basil Larksden | 73 | 2026-10-26 | Getting out of the bath at home |
| [SIM-019](documents/19-referral-growing-out-of-a-moulded-seat.pdf) | Ines Thornay | 15 | 2026-12-09 | Growing out of a moulded seat |
| [SIM-020](documents/20-referral-return-to-choir-after-voice-loss.pdf) | Jules Inkworth | 45 | 2026-11-12 | Return to choir after voice loss |

## Discharge plans

| PDF | Person | Age | Date | Focus |
| --- | --- | ---: | --- | --- |
| [SIM-021](documents/21-discharge-urinary-infection-and-supply-renewal.pdf) | Tavia Merroway | 33 | 2026-09-09 | Urinary infection and supply renewal |
| [SIM-022](documents/22-discharge-hydration-and-return-to-school.pdf) | Ishan Avendell | 7 | 2026-09-18 | Hydration and return to school |
| [SIM-023](documents/23-discharge-stroke-rehabilitation-handover.pdf) | Elvie Quinceby | 78 | 2026-09-28 | Stroke rehabilitation handover |
| [SIM-024](documents/24-discharge-appendectomy-and-interpreter-booking.pdf) | Sorin Vintmere | 46 | 2026-10-02 | Appendectomy and interpreter booking |
| [SIM-025](documents/25-discharge-hip-surgery-and-accessible-transport.pdf) | Anouk Valegrove | 14 | 2026-10-15 | Hip surgery and accessible transport |
| [SIM-026](documents/26-discharge-overnight-study-and-accessible-report.pdf) | Zef Tidermore | 21 | 2026-10-23 | Overnight study and accessible report |
| [SIM-027](documents/27-discharge-community-follow-up-and-medical-leave.pdf) | Ruhi Cairnlee | 42 | 2026-11-04 | Community follow-up and medical leave |
| [SIM-028](documents/28-discharge-wrist-fracture-and-evening-assistance.pdf) | Delphine Larknell | 85 | 2026-11-17 | Wrist fracture and evening assistance |
| [SIM-029](documents/29-discharge-video-eeg-and-nursery-paperwork.pdf) | Oren Quilmere | 4 | 2026-12-03 | Video EEG and nursery paperwork |
| [SIM-030](documents/30-discharge-new-ileostomy-and-supply-coverage.pdf) | Tarek Brynlow | 58 | 2026-12-10 | New ileostomy and supply coverage |

## Therapy plans

| PDF | Person | Age | Date | Focus |
| --- | --- | ---: | --- | --- |
| [SIM-031](documents/31-therapy-setting-up-a-recording-desk.pdf) | Anouk Yarrowby | 34 | 2026-09-10 | Setting up a recording desk |
| [SIM-032](documents/32-therapy-taking-turns-during-pretend-play.pdf) | Tavian Hazelwick | 6 | 2026-10-06 | Taking turns during pretend play |
| [SIM-033](documents/33-therapy-walking-to-the-fishing-pier.pdf) | Ilyas Cindervale | 72 | 2026-09-23 | Walking to the fishing pier |
| [SIM-034](documents/34-therapy-winter-coat-fasteners.pdf) | Fenna Junelake | 9 | 2026-11-02 | Winter coat fasteners |
| [SIM-035](documents/35-therapy-booking-a-ride-by-phone.pdf) | Mirel Pinehart | 48 | 2026-11-19 | Booking a ride by phone |
| [SIM-036](documents/36-therapy-access-to-the-theatre-stage.pdf) | Joël Hollinby | 16 | 2026-10-16 | Access to the theatre stage |
| [SIM-037](documents/37-therapy-tracking-benefits-paperwork.pdf) | Suri Zephyrton | 28 | 2026-12-08 | Tracking benefits paperwork |
| [SIM-038](documents/38-therapy-leading-the-book-group.pdf) | Etta Galehart | 81 | 2026-09-14 | Leading the book group |
| [SIM-039](documents/39-therapy-changing-buses-after-work.pdf) | Vale Uplin | 41 | 2026-12-11 | Changing buses after work |
| [SIM-040](documents/40-therapy-packing-ceramics-for-market.pdf) | Kavi Yewston | 22 | 2026-10-28 | Packing ceramics for market |

## School plans

| PDF | Person | Age | Date | Focus |
| --- | --- | ---: | --- | --- |
| [SIM-041](documents/41-school-first-bell-and-bus-handover.pdf) | Pella Kestrow | 5 | 2026-09-09 | First bell and bus handover |
| [SIM-042](documents/42-school-signing-access-for-the-puppet-show.pdf) | Navir Zennell | 7 | 2026-09-17 | Signing access for the puppet show |
| [SIM-043](documents/43-school-accessible-route-to-the-orchard.pdf) | Odel Fennick | 9 | 2026-09-28 | Accessible route to the orchard |
| [SIM-044](documents/44-school-private-breaks-during-the-school-day.pdf) | Sio Oakhurst | 10 | 2026-10-06 | Private breaks during the school day |
| [SIM-045](documents/45-school-map-reading-and-tactile-materials.pdf) | Brinley Norvale | 11 | 2026-10-19 | Map reading and tactile materials |
| [SIM-046](documents/46-school-shorter-afternoons-and-music-club.pdf) | Temi Dawnhill | 12 | 2026-10-29 | Shorter afternoons and music club |
| [SIM-047](documents/47-school-communication-device-on-debate-day.pdf) | Essia Mosslow | 13 | 2026-11-05 | Communication device on debate day |
| [SIM-048](documents/48-school-changing-rooms-for-timed-assessments.pdf) | Yori Bellmere | 14 | 2026-11-16 | Changing rooms for timed assessments |
| [SIM-049](documents/49-school-library-placement-and-grip-fatigue.pdf) | Kiran Eastmarsh | 16 | 2026-11-26 | Library placement and grip fatigue |
| [SIM-050](documents/50-school-winter-term-travel-and-course-choices.pdf) | Leni Wrenlow | 18 | 2026-12-09 | Winter term travel and course choices |
