# Demo script (under 3 minutes; 3:10 with the optional voice step)

Shows the core loop **REPORT → EXTRACT → RANK → CLAIM → DELIVERED**, then what coordinators get. Everything shown is
real except the clearly labelled **SIMULATED** sample reports.

## Before the demo (10 minutes, once)
1. Deploy the latest code: `git pull` then `bash scripts/deploy.sh` (all smoke checks PASS).
2. Accounts (sign up on the app, then on the Coordinator tab):
   - **Coordinator** account in the `coordinators` group (first one via the AWS console; see docs/TEAM_ACCESS.md).
   - **Volunteer** account, verified with **Verify** on the Coordinator tab. Sign in once to check it can claim.
3. **Within 90 minutes before the demo**: `bash scripts/seed-demo.sh` → 40 simulated Varanasi reports (35 requests,
   some merged, 3 delivered, 2 claimed). Duplicates merge only within 2 hours of the last report at a spot, so a seed
   done the day before won't merge with the live report in step 0:15.
4. Open three browser windows (use a private window for each account):
   **A** Report page (not signed in) · **B** **Find requests**, signed in as the volunteer · **C** **Coordinator** dashboard.
5. Have this ready to paste. It is at Machhodari, which has a simulated blanket report from the seed, so it merges:
   text `Machhodari ke paas 3 log aur aa gaye, kambal chahiye, bahut thand` · coordinates `25.3216`, `83.0206`

After the demo: `bash scripts/seed-demo.sh --remove` deletes all simulated requests (real reports are never touched).

## Script

| Time | Window | Do | Say |
|---|---|---|---|
| 0:00 | A | Show the home page (Varanasi illustration, **Report a need** / **Volunteer sign in**) | "Winter nights in Varanasi: people sleeping outside, volunteers with blankets, and messages like *'2 log station gate ke paas, kambal nahi hai'* in WhatsApp groups. Nobody knows who needs help first." |
| 0:15 | A | **Report a need** → paste the text → **Enter coordinates manually** → type the coordinates (the pin appears) → **Send report** | "Anyone can report, no login, in Hindi, English or Hinglish. No photos, no names." |
| 0:35 | A | Read the receipt: the outcome first (“We added your report to an existing request.”), then **How we understood this report** | "We pulled out the need, the number of people and the place, and looked up tonight's temperature. Someone already reported this spot, so instead of a duplicate this became a **second independent report**, which raises confidence and priority." *(Extraction shows "rule-based parser" until Bedrock access is enabled; with it, "AI (Amazon Bedrock)".)* |
| 0:55 | B | **Find requests**: point at the map and the top card, open **Why this priority?**, press **Show on map** | "Volunteers see a ranked list. Every score is **explained**: cold, number of people, waiting time and extra reports, with a breakdown bar. No black box." |
| 1:15 | B | **Claim this request** on the top card | "Claiming is atomic: if two volunteers tap at the same moment, exactly one wins; the other is told to pick another." |
| 1:30 | B | **Go to My claims** → **Get directions** → note "3 kambal diye" → **Mark delivered** | "Only verified volunteers see the exact spot. Delivery closes the loop." |
| 1:50 | C | **Coordinator** dashboard: **Needs attention** box and the counts | "Coordinators see what is going wrong: a critical request nobody has claimed for 30 minutes, a claim stuck for 2 hours. The dashboard shows these warnings as soon as it loads." |
| 2:10 | C | Follow the attention link → **Release claim**; rail → **Volunteers** → Verify; rail → **Inventory** estimate | "One tap frees a stuck claim. New volunteers are verified here, no AWS console. Stock shows blankets needed versus blankets in hand." |
| 2:35 | A | Public view: a signed-out visitor sees the sign-in panel; unverified accounts see ~1 km areas only | "The public sees only approximate areas, never exact locations or report text." |
| 2:45 | A | Optional: **Speak instead**, say *"do log station ke paas, kambal nahi hai"*, stop | "People who can't type can speak. The audio is deleted the moment it becomes text, and they check the text before sending." |
| 3:00 | | Close | "Built serverless on AWS, about zero cost when idle, with daily caps on AI and transcription spend." |

## If something goes wrong
- **Claim shows "not verified"**: the volunteer needs to sign out and in again after being verified.
- **Report says "Could not find this place"**: use **Choose on map** (geocoding only knows Varanasi landmarks).
- **Demo laptop is outside Varanasi**: don't use **Use current location** for the report (the form refuses points outside the pilot). Use **Choose on map** or the coordinates above. The volunteer queue stays on Varanasi either way.
- **No "Needs attention" items**: the seed's stuck claim appears straight away. Critical items need a score of 50+,
  which depends on tonight's temperature, so on a warm night there may be none.
