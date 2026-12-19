/**
 * DEMO DATA: 40 SIMULATED Varanasi reports (every stored request has is_simulated = true and shows a
 * "SIMULATED" tag). Reports go through the real ingest path (rule extractor, scoring, duplicate merge), with
 * report times spread over the last ~4 hours so waiting time shows in the scores. A few are then claimed and
 * delivered by simulated volunteers, so the coordinator dashboard has something in every section.
 *
 *   Seed:    npx tsx scripts/seed-demo.ts
 *   Remove:  npx tsx scripts/seed-demo.ts --remove     (deletes ONLY is_simulated requests; real reports are safe)
 *
 * Storage comes from the usual env (src/lib/config.ts): STORAGE_MODE=memory for the local API, or
 * REQUESTS_TABLE + CLAIMS_TABLE (+ DYNAMODB_ENDPOINT) for DynamoDB. For the deployed stack use
 * scripts/seed-demo.sh, which reads the table names from the stack outputs and asks before writing.
 * No Bedrock calls (rules only). Temperature: live Open-Meteo, or 7 °C if it can't be reached (printed).
 */
import { extractWithRules } from '../src/domain/ruleExtractor.js';
import { REQUEST_STATUSES } from '../src/domain/types.js';
import { getRequestRepository } from '../src/lib/config.js';
import { ingestReport, type IngestOutcome } from '../src/services/requestService.js';
import { createOpenMeteoLookup } from '../src/services/weather.js';

interface Sample {
  text: string;
  lat: number;
  lon: number;
  /** Minutes before now. */
  ago: number;
}

// Approximate public landmarks only (no real people or addresses). Several are near-duplicates of an earlier
// report (same spot, same need) and merge when within the 2 h window, as they would in real use.
export const SAMPLES: Sample[] = [
  { text: '3 log Dashashwamedh ghat ke paas so rahe hain, kambal nahi hai', lat: 25.3066, lon: 83.0104, ago: 235 },
  { text: 'Assi ghat ki seedhiyon par 2 bujurg, bahut thand hai', lat: 25.2867, lon: 83.006, ago: 228 },
  { text: 'Cantt station ke bahar 5 log, kambal chahiye', lat: 25.3245, lon: 82.987, ago: 220 },
  { text: 'Godowlia chowk ke paas ek aadmi kaanp raha hai', lat: 25.3089, lon: 83.0076, ago: 214 },
  { text: 'Manikarnika ghat ke peeche 4 log, razai nahi hai', lat: 25.3108, lon: 83.0136, ago: 205 },
  { text: 'Lanka gate ke saamne 2 bachche aur maa, khana nahi khaya', lat: 25.2776, lon: 82.9997, ago: 198 },
  { text: 'Dashashwamedh ghat par teen log thand mein, kambal do please', lat: 25.30665, lon: 83.01045, ago: 190 },
  { text: 'Kashi station platform ke bahar 6 log so rahe hain, bahut thand', lat: 25.3295, lon: 83.033, ago: 182 },
  { text: 'Sigra chauraha ke paas ek budhi amma, bukhar hai, dawai chahiye', lat: 25.3162, lon: 82.9875, ago: 176 },
  { text: 'Maidagin park ke andar 3 log, kapde kam hain, sweater chahiye', lat: 25.32, lon: 83.0142, ago: 170 },
  { text: 'Rajghat bridge ke neeche 7 log, kambal nahi hai', lat: 25.324, lon: 83.035, ago: 163 },
  { text: 'Cantt station ke bahar ab 6 log hain, kambal chahiye jaldi', lat: 25.32455, lon: 82.98705, ago: 157 },
  { text: 'Lahurabir chauraha ke paas 2 log footpath par, thand', lat: 25.3233, lon: 83.009, ago: 150 },
  { text: 'Chowk thana ke saamne ek aadmi, chot lagi hai, doctor chahiye', lat: 25.3134, lon: 83.0107, ago: 144 },
  { text: 'Ravidas ghat ke paas 4 mazdoor, khana nahi mila', lat: 25.281, lon: 83.013, ago: 138 },
  { text: 'Bhelupur ke paas mandir ke bahar 2 log, kambal chahiye', lat: 25.296, lon: 82.999, ago: 131 },
  { text: 'Nadesar ke paas ek parivar, 5 log, raat basera nahi mila', lat: 25.336, lon: 82.98, ago: 125 },
  { text: 'Kamachha ke paas 1 bachcha akela, thand se kaanp raha hai', lat: 25.303, lon: 82.996, ago: 118 },
  { text: 'Assi ghat par 2 bujurg abhi bhi hain, thand bahut', lat: 25.28675, lon: 83.00605, ago: 112 },
  { text: 'Pandeypur flyover ke neeche 3 log, kambal nahi', lat: 25.348, lon: 82.993, ago: 106 },
  { text: 'Orderly bazaar ke paas 2 log, chappal aur jacket nahi hai', lat: 25.337, lon: 82.969, ago: 100 },
  { text: 'Manikarnika ghat ke peeche 5 log ab, razai chahiye', lat: 25.31085, lon: 83.01365, ago: 94 },
  { text: 'Sarnath museum road par 2 log, khana chahiye', lat: 25.3786, lon: 83.0245, ago: 88 },
  { text: 'Dashashwamedh road par ek aadmi bimar, dawai chahiye', lat: 25.3075, lon: 83.0082, ago: 82 },
  { text: 'Kashi Vishwanath gate 4 ke paas 3 log, bahut thand', lat: 25.3109, lon: 83.0107, ago: 76 },
  { text: 'BHU hospital gate ke bahar 4 log, kambal chahiye', lat: 25.2745, lon: 82.9985, ago: 70 },
  { text: 'Rajghat bridge ke neeche 8 log, bachche bhi hain, kambal', lat: 25.32405, lon: 83.03505, ago: 64 },
  { text: 'Lahartara ke paas railway line ke kinare 3 log, thand', lat: 25.307, lon: 82.968, ago: 58 },
  { text: 'Golgadda ke paas 2 log, khana nahi khaya subah se', lat: 25.327, lon: 83.024, ago: 52 },
  { text: 'Shivpur ke paas ek bujurg, sweater nahi hai', lat: 25.352, lon: 82.968, ago: 46 },
  { text: 'Cantt bus stand ke paas 4 log so rahe hain, kambal nahi', lat: 25.3218, lon: 82.9908, ago: 40 },
  { text: 'Ramnagar road par 2 log, bahut thand, razai chahiye', lat: 25.282, lon: 83.024, ago: 34 },
  { text: 'Kashi station ke bahar 6 log, thand se kaanp rahe hain', lat: 25.32955, lon: 83.03305, ago: 30 },
  { text: 'Sonarpura ke paas 1 aadmi, bukhar hai, dawai', lat: 25.2975, lon: 83.0058, ago: 26 },
  { text: 'Luxa road par 3 log footpath par, kambal chahiye', lat: 25.3045, lon: 83.0005, ago: 22 },
  { text: 'Mughalsarai road ke paas 2 log, raat basera chahiye', lat: 25.3215, lon: 83.0395, ago: 18 },
  { text: 'Panchganga ghat par 3 log, bahut thand hai', lat: 25.3155, lon: 83.0185, ago: 14 },
  { text: 'Durga mandir ke bahar 2 bachche, khana chahiye', lat: 25.2895, lon: 82.9995, ago: 10 },
  { text: 'Machhodari ke paas 4 log, kambal nahi hai', lat: 25.3215, lon: 83.0205, ago: 6 },
  { text: 'Nai sadak ke paas ek aadmi so raha hai, thand', lat: 25.3115, lon: 83.0025, ago: 2 },
];

const SIM_VOLUNTEERS = ['sim-volunteer-1', 'sim-volunteer-2'];

async function remove(): Promise<void> {
  const repo = getRequestRepository();
  let removed = 0;
  for (const status of REQUEST_STATUSES) {
    for (const r of await repo.listByStatus(status, 1000)) {
      if (r.is_simulated && (await repo.deleteSimulated(r.id))) removed++;
    }
  }
  console.log(`Removed ${removed} simulated request(s). Real reports were not touched.`);
}

async function seed(): Promise<void> {
  const repo = getRequestRepository();
  const live = createOpenMeteoLookup();
  const probe = await live(25.3176, 82.9739);
  const fallback = 7;
  console.log(probe === null ? `Open-Meteo unreachable: using ${fallback} °C for every report (simulated).` : `Live temperature in Varanasi: ${probe} °C.`);
  const temperature = async () => probe ?? fallback;

  const base = Date.now();
  const counts: Record<IngestOutcome, number> = { new: 0, merged: 0, repeat: 0 };
  const created: string[] = [];
  for (const s of [...SAMPLES].sort((a, b) => b.ago - a.ago)) {
    const at = new Date(base - s.ago * 60_000);
    const { request, outcome } = await ingestReport(
      { text: s.text, lat: s.lat, lon: s.lon },
      { repo, extract: async (t) => extractWithRules(t), temperature, now: () => at, simulated: true },
    );
    counts[outcome]++;
    if (outcome === 'new') created.push(request.id);
  }

  // Simulated volunteer activity: 3 delivered, 2 still claimed (one claimed 3 h ago → "Needs attention").
  const oldest = created.slice(0, 5);
  const plan: Array<{ claimAgo: number; deliverAgo?: number; note?: string }> = [
    { claimAgo: 200, deliverAgo: 170, note: '3 kambal diye (simulated)' },
    { claimAgo: 190, deliverAgo: 150, note: '2 kambal + chai (simulated)' },
    { claimAgo: 160, deliverAgo: 120, note: 'delivered (simulated)' },
    { claimAgo: 180 },
    { claimAgo: 25 },
  ];
  for (const [i, id] of oldest.entries()) {
    const p = plan[i]!;
    const vol = SIM_VOLUNTEERS[i % 2]!;
    await repo.claim(id, vol, new Date(base - p.claimAgo * 60_000).toISOString());
    if (p.deliverAgo !== undefined) await repo.deliver(id, vol, new Date(base - p.deliverAgo * 60_000).toISOString(), p.note);
  }
  console.log(
    `Seeded ${SAMPLES.length} simulated reports → ${counts.new} requests (${counts.merged} merged as duplicates, ${counts.repeat} repeats); ` +
      '3 delivered and 2 claimed by simulated volunteers. Remove with --remove.',
  );
}

const run = process.argv.includes('--remove') ? remove : seed;
run().catch((err) => {
  console.error(err);
  process.exit(1);
});
