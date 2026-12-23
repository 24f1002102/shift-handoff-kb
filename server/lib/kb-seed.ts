// Synthetic seed notes for the Shift Handoff KB. Every record here is invented
// for the demo. Original code, Apache-2.0.
import type { AppKitWithLakebase } from './kb-store';
import { indexNote } from './indexer';

interface SeedNote {
  key: string;
  title: string;
  note_type: 'instruction' | 'log' | 'evidence' | 'general';
  status?: 'open' | 'resolved';
  doc_key?: string;
  version?: number;
  effective_days_ago?: number;
  priority: 'critical' | 'high' | 'normal' | 'low';
  due_hours?: number;
  tags: string[];
  body: string;
  supersedes?: string;
}

const NOTES: SeedNote[] = [
  {
    key: 'seal-v1',
    title: 'Line 3 case sealer settings',
    note_type: 'instruction',
    doc_key: 'line3-case-sealer',
    version: 1,
    effective_days_ago: 40,
    priority: 'normal',
    tags: ['line-3', 'sealing', 'sop'],
    body: `# Line 3 case sealer settings

Applies to the hot-melt case sealer on **Line 3** (cereal cartons, 12-pack cases).

| Setting | Value |
|---|---|
| Glue tank temperature | 185 °C |
| Hose and gun temperature | 185 °C |
| Compression time | 1.2 s |

- Check the bead pattern on the first case of every shift.
- If a flap pops open on the conveyor, stop the line and call maintenance.`,
  },
  {
    key: 'seal-v2',
    title: 'Line 3 case sealer settings',
    note_type: 'instruction',
    doc_key: 'line3-case-sealer',
    version: 2,
    effective_days_ago: 3,
    priority: 'high',
    tags: ['line-3', 'sealing', 'sop'],
    supersedes: 'seal-v1',
    body: `# Line 3 case sealer settings (v2)

Changed after the switch to the new low-temperature hot melt (see [[Glue supplier change: low-temp hot melt]]).

| Setting | Value |
|---|---|
| Glue tank temperature | **165 °C** |
| Hose and gun temperature | **170 °C** |
| Compression time | 1.5 s |

- Do **not** run above 175 °C: the new glue chars and strings.
- Check the bead pattern on the first case of every shift and after every glue refill.
- Fibre-tear test: pull one flap per hour, at least 80% fibre tear is a pass. Log it in [[Seal fibre-tear checks]].`,
  },
  {
    key: 'glue',
    title: 'Glue supplier change: low-temp hot melt',
    note_type: 'evidence',
    priority: 'normal',
    tags: ['sealing', 'supplier'],
    body: `## What changed
Purchasing switched Line 3 to a low-temperature hot melt to save energy and reduce burns.

## Supplier data sheet (summary)
- Application range 150–175 °C
- Open time is shorter than the old glue, so compression time goes up to 1.5 s.

Approved by the process engineer. The new settings are in [[Line 3 case sealer settings]].`,
  },
  {
    key: 'fibre',
    title: 'Seal fibre-tear checks',
    note_type: 'evidence',
    priority: 'normal',
    tags: ['line-3', 'sealing', 'quality'],
    body: `| Time | Shift | Fibre tear | Result |
|---|---|---|---|
| 06:10 | A | 90% | pass |
| 07:15 | A | 85% | pass |
| 08:20 | A | 60% | **fail**: glue tank was at 158 °C after a refill |
| 08:45 | A | 88% | pass after the tank reached 165 °C |

Linked log: [[Line 3 flaps opening after glue refill]].`,
  },
  {
    key: 'log-flaps',
    title: 'Line 3 flaps opening after glue refill',
    note_type: 'log',
    status: 'open',
    priority: 'critical',
    due_hours: 4,
    tags: ['line-3', 'sealing', 'quality'],
    body: `Shift A, 08:20. Three cases came off with the top flap open, right after the glue refill.

- Tank was at 158 °C, below the 165 °C setpoint, because the refill pellets were cold.
- Held 2 pallets (pallet tags **P-3381** and **P-3382**) for re-inspection.

**Still open:** quality must re-inspect the two held pallets before they ship. Maintenance asked to check the tank heater band.
See [[Seal fibre-tear checks]].`,
  },
  {
    key: 'log-labeller',
    title: 'Line 1 labeller: skewed labels fixed',
    note_type: 'log',
    status: 'resolved',
    priority: 'normal',
    tags: ['line-1', 'labelling'],
    body: `Skewed labels on Line 1 from 05:40. The label web guide had drifted.
Re-centred the guide and replaced the worn peel plate. Ran 200 bottles, all labels straight. **Resolved** at 06:30.`,
  },
  {
    key: 'log-metal',
    title: 'Line 2 metal detector test due',
    note_type: 'log',
    status: 'open',
    priority: 'high',
    due_hours: 2,
    tags: ['line-2', 'food-safety'],
    body: `The 4-hourly metal detector test on Line 2 is due at the start of the next shift.
Use the ferrous 2.0 mm, non-ferrous 2.5 mm and stainless 3.0 mm test wands. Follow [[Metal detector test procedure]].`,
  },
  {
    key: 'metal-sop',
    title: 'Metal detector test procedure',
    note_type: 'instruction',
    doc_key: 'metal-detector-test',
    version: 1,
    effective_days_ago: 90,
    priority: 'high',
    tags: ['food-safety', 'sop'],
    body: `# Metal detector test (all lines)

Every **4 hours** and after any product changeover:

1. Pass each test wand (ferrous 2.0 mm, non-ferrous 2.5 mm, stainless 3.0 mm) through the aperture in the middle of a pack.
2. The reject arm must remove the pack every time.
3. If any wand is missed: **stop the line**, quarantine everything since the last good test, and call the shift manager.
4. Record the result on the line checklist.`,
  },
  {
    key: 'changeover',
    title: 'Line 3 changeover checklist: 12-pack to 24-pack',
    note_type: 'instruction',
    doc_key: 'line3-changeover-12-24',
    version: 1,
    effective_days_ago: 20,
    priority: 'normal',
    tags: ['line-3', 'changeover', 'sop'],
    body: `- [ ] Swap the case magazine guides to the 24-pack size
- [ ] Set the case erector to recipe **R24**
- [ ] Re-check glue settings against [[Line 3 case sealer settings]]
- [ ] Run 5 empty cases, check squareness
- [ ] First full case signed off by quality`,
  },
  {
    key: 'general-contacts',
    title: 'Who to call on night shift',
    note_type: 'general',
    priority: 'low',
    tags: ['contacts'],
    body: `- Maintenance on call: radio channel 4
- Quality on call: radio channel 6
- Shift manager: radio channel 1

Use the radio first; the desk phone is not staffed after 22:00.`,
  },
];

const TAG_COLORS: Record<string, string> = {
  'line-1': '#3A5BA0',
  'line-2': '#8E3B8E',
  'line-3': '#FF3621',
  sealing: '#B8860B',
  sop: '#0B2026',
  quality: '#1B7F5C',
  'food-safety': '#1B7F5C',
  supplier: '#4F6D7A',
  labelling: '#3A5BA0',
  changeover: '#B8860B',
  contacts: '#4F6D7A',
};

export async function seedKbIfEmpty(appkit: AppKitWithLakebase) {
  const { rows } = await appkit.lakebase.query('SELECT COUNT(*)::int AS n FROM kb.notes');
  if (Number(rows[0].n) > 0) return;
  console.log('[kb] seeding synthetic shift notes');
  const ids = new Map<string, string>();
  for (const n of NOTES) {
    const ins = await appkit.lakebase.query(
      `INSERT INTO kb.notes (title, body_md, note_type, status, doc_key, version, effective_from, priority, due_at, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,
               CASE WHEN $7::int IS NULL THEN NULL ELSE NOW() - make_interval(days => $7::int) END,
               $8,
               CASE WHEN $9::int IS NULL THEN NULL ELSE NOW() + make_interval(hours => $9::int) END,
               'seed','seed') RETURNING id`,
      [n.title, n.body, n.note_type, n.status ?? null, n.doc_key ?? null, n.version ?? 1, n.effective_days_ago ?? null, n.priority, n.due_hours ?? null]
    );
    ids.set(n.key, ins.rows[0].id as string);
    for (const tag of n.tags) {
      const t = await appkit.lakebase.query(
        `INSERT INTO kb.tags (name, color) VALUES ($1, $2) ON CONFLICT (lower(name)) DO UPDATE SET name = kb.tags.name RETURNING id`,
        [tag, TAG_COLORS[tag] ?? '#4F6D7A']
      );
      await appkit.lakebase.query('INSERT INTO kb.note_tags VALUES ($1, $2) ON CONFLICT DO NOTHING', [ins.rows[0].id, t.rows[0].id]);
    }
  }
  // Links: supersedes + [[wiki]] mentions (latest version wins on shared titles).
  for (const n of NOTES) {
    const from = ids.get(n.key)!;
    if (n.supersedes) {
      await appkit.lakebase.query(`INSERT INTO kb.note_links VALUES ($1, $2, 'supersedes') ON CONFLICT DO NOTHING`, [from, ids.get(n.supersedes)]);
    }
    for (const m of n.body.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
      const target = NOTES.filter((x) => x.title.toLowerCase() === m[1].trim().toLowerCase()).sort((a, b) => (b.version ?? 1) - (a.version ?? 1))[0];
      if (target && target.key !== n.key) {
        await appkit.lakebase.query(`INSERT INTO kb.note_links VALUES ($1, $2, 'wiki') ON CONFLICT DO NOTHING`, [from, ids.get(target.key)]);
      }
    }
  }
  for (const id of ids.values()) {
    try {
      await indexNote(appkit, id);
    } catch {
      /* status stored on the note; /api/reindex retries */
    }
  }
  console.log(`[kb] seeded ${ids.size} notes`);
}

/** Give seed tags their colours if they were created with the default colour. */
export async function recolorSeedTags(appkit: AppKitWithLakebase) {
  for (const [name, color] of Object.entries(TAG_COLORS)) {
    await appkit.lakebase.query(`UPDATE kb.tags SET color = $2 WHERE lower(name) = $1 AND color = '#0B2026' AND $2 <> '#0B2026'`, [name, color]);
  }
}
