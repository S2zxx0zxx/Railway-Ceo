// Provisional private-playable Indian corridor topology (NOT Survey of India / OSM certified real data).
// All IDs and parameters are fictional scenario fixtures structured for R11/C03 RailGraph validation.

export const PROVISIONAL_IN_REGION_ID = 'in-corridors-provisional';

const PROV = {
  sourceUrl: 'urn:railway:fictional-in-corridors-v1',
  sourceId: 'fictional-corridor-topology',
  sourceVersion: '1',
  license: 'private-owner-playable-only',
  qualityFlags: ['PROVISIONAL_CORRIDOR_TOPOLOGY', 'NOT_SOI_REAL_GEOGRAPHY'],
};

interface StationDef {
  id: string;
  nodeId: string;
  name: string;
  coordinates: [number, number];
  hub?: boolean;
  zone: string;
}

export const INDIAN_CORRIDOR_STATIONS: readonly StationDef[] = [
  { id: 's-hwh', nodeId: 'n-hwh', name: 'Howrah Junction', coordinates: [88.3426, 22.5839], hub: true, zone: 'Eastern' },
  { id: 's-kgp', nodeId: 'n-kgp', name: 'Kharagpur Junction', coordinates: [87.3236, 22.3302], zone: 'South Eastern' },
  { id: 's-asn', nodeId: 'n-asn', name: 'Asansol Junction', coordinates: [86.9524, 23.6889], zone: 'Eastern' },
  { id: 's-dhn', nodeId: 'n-dhn', name: 'Dhanbad Junction', coordinates: [86.4304, 23.7957], zone: 'East Central' },
  { id: 's-tata', nodeId: 'n-tata', name: 'Tatanagar Junction', coordinates: [86.2029, 22.7697], zone: 'South Eastern' },
  { id: 's-rou', nodeId: 'n-rou', name: 'Rourkela Junction', coordinates: [84.8536, 22.2286], zone: 'South Eastern' },
  { id: 's-gaya', nodeId: 'n-gaya', name: 'Gaya Junction', coordinates: [85.0002, 24.7914], zone: 'East Central' },
  { id: 's-pnbe', nodeId: 'n-pnbe', name: 'Patna Junction', coordinates: [85.1376, 25.6039], zone: 'East Central' },
  { id: 's-ddu', nodeId: 'n-ddu', name: 'Pt. DDU Junction', coordinates: [83.1197, 25.2804], zone: 'East Central' },
  { id: 's-bsb', nodeId: 'n-bsb', name: 'Varanasi Junction', coordinates: [82.9873, 25.3279], zone: 'Northern' },
  { id: 's-pryj', nodeId: 'n-pryj', name: 'Prayagraj Junction', coordinates: [81.8342, 25.4448], zone: 'North Central' },
  { id: 's-lko', nodeId: 'n-lko', name: 'Lucknow Charbagh', coordinates: [80.9212, 26.8317], zone: 'Northern' },
  { id: 's-cnb', nodeId: 'n-cnb', name: 'Kanpur Central', coordinates: [80.3511, 26.4539], zone: 'North Central' },
  { id: 's-agc', nodeId: 'n-agc', name: 'Agra Cantt', coordinates: [77.9899, 27.1583], zone: 'North Central' },
  { id: 's-ndls', nodeId: 'n-ndls', name: 'New Delhi', coordinates: [77.2197, 28.6419], hub: true, zone: 'Northern' },
  { id: 's-bsp', nodeId: 'n-bsp', name: 'Bilaspur Junction', coordinates: [82.1409, 22.0797], zone: 'South East Central' },
  { id: 's-ngp', nodeId: 'n-ngp', name: 'Nagpur Junction', coordinates: [79.0882, 21.1525], zone: 'Central' },
  { id: 's-et', nodeId: 'n-et', name: 'Itarsi Junction', coordinates: [77.7667, 22.6152], zone: 'West Central' },
  { id: 's-bpl', nodeId: 'n-bpl', name: 'Bhopal Junction', coordinates: [77.4126, 23.2683], zone: 'West Central' },
  { id: 's-csmt', nodeId: 'n-csmt', name: 'Mumbai CSMT', coordinates: [72.8347, 18.9398], hub: true, zone: 'Central' },
  { id: 's-pune', nodeId: 'n-pune', name: 'Pune Junction', coordinates: [73.8744, 18.5289], zone: 'Central' },
  { id: 's-sbc', nodeId: 'n-sbc', name: 'Bengaluru City', coordinates: [77.5713, 12.9781], hub: true, zone: 'South Western' },
];

interface CorridorDef {
  id: string;
  a: string;
  b: string;
  km: number;
  speedKmh: number;
  electrified: boolean;
  gauges?: number[];
  gradePermille?: number;
  trackClass?: 'main' | 'suburban' | 'freight' | 'branch';
}

export const INDIAN_CORRIDOR_SEGMENTS: readonly CorridorDef[] = [
  // Eastern Grand Chord & Mainline (parallel alternate corridors!)
  { id: 'hwh-asn', a: 'n-hwh', b: 'n-asn', km: 213, speedKmh: 130, electrified: true, trackClass: 'main' },
  { id: 'asn-dhn', a: 'n-asn', b: 'n-dhn', km: 59, speedKmh: 130, electrified: true, gradePermille: 4, trackClass: 'main' },
  { id: 'dhn-gaya', a: 'n-dhn', b: 'n-gaya', km: 199, speedKmh: 130, electrified: true, gradePermille: 8, trackClass: 'main' },
  { id: 'gaya-ddu', a: 'n-gaya', b: 'n-ddu', km: 203, speedKmh: 130, electrified: true, trackClass: 'main' },
  { id: 'asn-pnbe', a: 'n-asn', b: 'n-pnbe', km: 332, speedKmh: 115, electrified: true, trackClass: 'main' },
  { id: 'pnbe-ddu', a: 'n-pnbe', b: 'n-ddu', km: 212, speedKmh: 120, electrified: true, trackClass: 'main' },
  { id: 'dhn-pnbe', a: 'n-dhn', b: 'n-pnbe', km: 292, speedKmh: 100, electrified: false, gradePermille: 6, trackClass: 'branch' },

  // Northern Trunk + Alternate Lucknow Loop + Dual-Gauge Heritage Link
  { id: 'ddu-pryj', a: 'n-ddu', b: 'n-pryj', km: 152, speedKmh: 160, electrified: true, trackClass: 'main' },
  { id: 'ddu-bsb', a: 'n-ddu', b: 'n-bsb', km: 18, speedKmh: 110, electrified: true, trackClass: 'suburban' },
  { id: 'bsb-pryj', a: 'n-bsb', b: 'n-pryj', km: 125, speedKmh: 105, electrified: false, trackClass: 'branch' },
  { id: 'bsb-lko', a: 'n-bsb', b: 'n-lko', km: 286, speedKmh: 115, electrified: true, trackClass: 'main' },
  { id: 'pryj-lko', a: 'n-pryj', b: 'n-lko', km: 200, speedKmh: 105, electrified: false, gauges: [1000, 1676], trackClass: 'branch' },
  { id: 'lko-cnb', a: 'n-lko', b: 'n-cnb', km: 74, speedKmh: 110, electrified: true, trackClass: 'suburban' },
  { id: 'pryj-cnb', a: 'n-pryj', b: 'n-cnb', km: 194, speedKmh: 160, electrified: true, trackClass: 'main' },
  { id: 'cnb-agc', a: 'n-cnb', b: 'n-agc', km: 251, speedKmh: 160, electrified: true, trackClass: 'main' },
  { id: 'cnb-ndls', a: 'n-cnb', b: 'n-ndls', km: 440, speedKmh: 160, electrified: true, trackClass: 'main' },
  { id: 'agc-ndls', a: 'n-agc', b: 'n-ndls', km: 195, speedKmh: 160, electrified: true, trackClass: 'main' },

  // South Eastern Steel & Mineral Belt
  { id: 'hwh-kgp', a: 'n-hwh', b: 'n-kgp', km: 116, speedKmh: 130, electrified: true, trackClass: 'suburban' },
  { id: 'kgp-tata', a: 'n-kgp', b: 'n-tata', km: 135, speedKmh: 120, electrified: true, trackClass: 'freight' },
  { id: 'tata-dhn', a: 'n-tata', b: 'n-dhn', km: 164, speedKmh: 95, electrified: false, gradePermille: 7, trackClass: 'freight' },
  { id: 'tata-rou', a: 'n-tata', b: 'n-rou', km: 164, speedKmh: 120, electrified: true, gradePermille: 5, trackClass: 'freight' },
  { id: 'rou-bsp', a: 'n-rou', b: 'n-bsp', km: 306, speedKmh: 120, electrified: true, trackClass: 'freight' },

  // Central, Western & Southern Diagonal Corridors
  { id: 'bsp-ngp', a: 'n-bsp', b: 'n-ngp', km: 412, speedKmh: 130, electrified: true, trackClass: 'main' },
  { id: 'ngp-et', a: 'n-ngp', b: 'n-et', km: 298, speedKmh: 125, electrified: true, gradePermille: 9, trackClass: 'main' },
  { id: 'et-bpl', a: 'n-et', b: 'n-bpl', km: 92, speedKmh: 130, electrified: true, trackClass: 'main' },
  { id: 'bpl-agc', a: 'n-bpl', b: 'n-agc', km: 506, speedKmh: 150, electrified: true, trackClass: 'main' },
  { id: 'csmt-pune', a: 'n-csmt', b: 'n-pune', km: 192, speedKmh: 115, electrified: true, gradePermille: 14, trackClass: 'suburban' },
  { id: 'csmt-et', a: 'n-csmt', b: 'n-et', km: 749, speedKmh: 125, electrified: true, gradePermille: 10, trackClass: 'main' },
  { id: 'csmt-ngp', a: 'n-csmt', b: 'n-ngp', km: 837, speedKmh: 120, electrified: true, gradePermille: 8, trackClass: 'freight' },
  { id: 'pune-ngp', a: 'n-pune', b: 'n-ngp', km: 888, speedKmh: 100, electrified: false, trackClass: 'branch' },
  { id: 'pune-sbc', a: 'n-pune', b: 'n-sbc', km: 845, speedKmh: 105, electrified: false, gauges: [1000, 1676], gradePermille: 7, trackClass: 'branch' },
  { id: 'ngp-sbc', a: 'n-ngp', b: 'n-sbc', km: 1094, speedKmh: 120, electrified: true, trackClass: 'main' },
];

export const INDIAN_EDGE_TRACK_CLASS = new Map<string, string>();
for (const c of INDIAN_CORRIDOR_SEGMENTS) {
  INDIAN_EDGE_TRACK_CLASS.set(c.id + '-fwd', c.trackClass ?? 'main');
  INDIAN_EDGE_TRACK_CLASS.set(c.id + '-rev', c.trackClass ?? 'main');
}

export function buildIndianCorridorGraphPack() {
  const byNode = new Map(INDIAN_CORRIDOR_STATIONS.map(s => [s.nodeId, s]));
  const nodes = INDIAN_CORRIDOR_STATIONS.map(s => ({
    id: s.nodeId,
    coordinates: s.coordinates,
    regionId: PROVISIONAL_IN_REGION_ID,
    provenance: PROV,
  }));
  const stations = INDIAN_CORRIDOR_STATIONS.map(s => ({
    id: s.id,
    name: s.name,
    coordinates: s.coordinates,
    nodeIds: [s.nodeId],
    regionId: PROVISIONAL_IN_REGION_ID,
    provenance: PROV,
  }));

  const edges: Array<Record<string, unknown>> = [];
  const edgesByNode = new Map<string, { incoming: string[]; outgoing: string[]; twin: Map<string, string> }>();
  for (const s of INDIAN_CORRIDOR_STATIONS) edgesByNode.set(s.nodeId, { incoming: [], outgoing: [], twin: new Map() });

  for (const c of INDIAN_CORRIDOR_SEGMENTS) {
    const na = byNode.get(c.a)!;
    const nb = byNode.get(c.b)!;
    const fwdId = `${c.id}-fwd`;
    const revId = `${c.id}-rev`;
    const shared = {
      lengthM: c.km * 1000,
      gaugeMm: c.gauges ?? [1676],
      electrification: c.electrified ? ('yes' as const) : ('no' as const),
      voltageV: c.electrified ? [25000] : null,
      frequencyHz: c.electrified ? [50] : null,
      maxSpeedKmh: c.speedKmh,
      active: true,
      access: 'allowed' as const,
      provenance: PROV,
    };
    edges.push({ id: fwdId, from: c.a, to: c.b, geometry: [na.coordinates, nb.coordinates], ...shared });
    edges.push({ id: revId, from: c.b, to: c.a, geometry: [nb.coordinates, na.coordinates], ...shared });
    edgesByNode.get(c.b)!.incoming.push(fwdId);
    edgesByNode.get(c.a)!.outgoing.push(fwdId);
    edgesByNode.get(c.a)!.incoming.push(revId);
    edgesByNode.get(c.b)!.outgoing.push(revId);
    edgesByNode.get(c.b)!.twin.set(fwdId, revId);
    edgesByNode.get(c.a)!.twin.set(revId, fwdId);
  }

  const turnRules: Array<{ incoming: string; outgoing: string; permitted: boolean; penaltyS: number; reversal: boolean }> = [];
  for (const [nodeId, info] of edgesByNode.entries()) {
    const st = byNode.get(nodeId)!;
    for (const inc of info.incoming) {
      for (const out of info.outgoing) {
        const isRev = info.twin.get(inc) === out;
        turnRules.push({
          incoming: inc,
          outgoing: out,
          permitted: isRev ? !!st.hub || info.incoming.length === 1 : true,
          penaltyS: isRev ? 180 : 30,
          reversal: isRev,
        });
      }
    }
  }

  return {
    schemaVersion: 1 as const,
    regionId: PROVISIONAL_IN_REGION_ID,
    graphSha256: '1'.repeat(64),
    nodes,
    stations,
    edges,
    turnRules,
  };
}
