#!/usr/bin/env python3
"""An independent reimplementation of Apex Kart Run's lap counting and ranking, checked against the
game's own answers.

The rules, from the brief:

  trackLap: nearest sample with the kart's last index as a hint; onTrack is the distance within the
  half width plus half the shoulder; progress advances by the signed shortest delta from lastAlong
  (a delta over half the lap wraps the other way); lapsDone rises by each whole lap crossed; the
  function records lastIndex.

  rank: finished karts by finishing time, then everyone else by progress.

Nothing here is imported from the game: the nearest-sample search is a plain linear scan over the
sampled centre line, recomputed from the control points, and the wrap rule is written out again.
"""
import json
import math
import sys

CONTROL_POINTS = [
    (392, 1382), (256, 1036), (340, 680), (640, 390), (1040, 300), (1400, 430),
    (1700, 280), (2100, 330), (2420, 610), (2460, 1040), (2160, 1330), (1760, 1400),
    (1450, 1170), (1159, 1251), (820, 1560), (699, 1150),
]
SAMPLE_COUNT = 480
HALF_WIDTH = 132
SHOULDER = 26
ON_TRACK_LIMIT = HALF_WIDTH + SHOULDER / 2
HINT_WINDOW = 26


def catmull_rom(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t
               + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
               + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
    y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t
               + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
               + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
    return x, y


def build_track():
    n = len(CONTROL_POINTS)
    per = SAMPLE_COUNT // n
    pts = []
    for i in range(n):
        p0 = CONTROL_POINTS[(i - 1) % n]
        p1 = CONTROL_POINTS[i]
        p2 = CONTROL_POINTS[(i + 1) % n]
        p3 = CONTROL_POINTS[(i + 2) % n]
        for k in range(per):
            pts.append(catmull_rom(p0, p1, p2, p3, k / per))
    along = [0.0]
    for i in range(1, len(pts)):
        along.append(along[-1] + math.dist(pts[i - 1], pts[i]))
    total = along[-1] + math.dist(pts[-1], pts[0])
    return pts, along, total


def shortest_delta(a, b, total):
    d = (b - a) % total
    if d > total / 2:
        d -= total
    if d < -total / 2:
        d += total
    return d


def nearest_hinted(pts, along, x, y, hint):
    n = len(pts)
    best, bestd2 = None, float('inf')
    for k in range(-HINT_WINDOW, HINT_WINDOW + 1):
        i = (hint + k) % n
        dx, dy = pts[i][0] - x, pts[i][1] - y
        d2 = dx * dx + dy * dy
        if d2 < bestd2:
            bestd2, best = d2, i
    return best, math.sqrt(bestd2), along[best]


def replay(walk, pts, along, total):
    """The document's lap rule, from scratch, one position at a time."""
    last_index = walk['startIndex']
    last_along = walk['startAlong']
    progress = walk['startAlong'] - total
    laps_done = 0
    out = []
    for x, y in walk['steps']:
        index, dist, at = nearest_hinted(pts, along, x, y, last_index)
        on_track = dist <= ON_TRACK_LIMIT
        delta = shortest_delta(last_along, at, total)
        progress += delta
        last_along = at
        last_index = index
        crossed = 0
        laps = math.floor(progress / total)
        if laps > laps_done:
            crossed = laps - laps_done
            laps_done = laps
        out.append({'crossed': crossed, 'progress': progress, 'lapsDone': laps_done,
                    'lastIndex': index, 'lastAlong': at, 'onTrack': on_track})
    return out


def rank(field):
    """Finished by time, then the rest by progress: the brief's rule, written independently."""
    def key(k):
        if k['finished']:
            return (0, k['finishTime'], k['id'])
        return (1, -k['progress'], k['id'])
    order = sorted(field, key=key)
    return [{'id': k['id'], 'place': i + 1} for i, k in enumerate(order)]


def close(a, b, tol=1e-6):
    return abs(a - b) <= tol * max(1.0, abs(a), abs(b))


def main():
    data = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'crosscheck-input.json'))
    pts, along, total = build_track()

    print(f"track length mine {total:.3f}  game {data['trackLength']:.3f}  "
          f"(diff {abs(total - data['trackLength']):.6f})")

    # --- shortestDelta
    delta_bad = 0
    for a, b, expect in data['shortestDeltaSamples']:
        got = shortest_delta(a, b, total)
        if not close(got, expect, 1e-9):
            delta_bad += 1
    print(f"shortestDelta: {len(data['shortestDeltaSamples'])} samples, {delta_bad} mismatched")

    # --- lap counting
    lap_steps = 0
    lap_bad = 0
    first_bad = None
    for walk, expected in zip(data['walks'], data['lapAnswers']):
        got = replay(walk, pts, along, total)
        for i, (g, e) in enumerate(zip(got, expected)):
            lap_steps += 1
            ok = (g['crossed'] == e['crossed'] and g['lapsDone'] == e['lapsDone']
                  and g['lastIndex'] == e['lastIndex'] and g['onTrack'] == e['onTrack']
                  and close(g['progress'], e['progress'], 1e-9)
                  and close(g['lastAlong'], e['lastAlong'], 1e-9))
            if not ok:
                lap_bad += 1
                if first_bad is None:
                    first_bad = (g, e)
    crossed_total = sum(e['lapsDone'] for ans in data['lapAnswers'] for e in [ans[-1]])
    print(f"lap counting: {lap_steps} kart-steps over {len(data['walks'])} walks, "
          f"{lap_bad} mismatched, total laps counted {crossed_total}")
    if first_bad:
        print("  first mismatch:", first_bad)

    # --- ranking
    rank_bad = 0
    for field, expected in zip(data['fields'], data['rankAnswers']):
        got = rank(field)
        by_id = {g['id']: g['place'] for g in got}
        for e in expected:
            if by_id.get(e['id']) != e['place']:
                rank_bad += 1
    print(f"ranking: {len(data['fields'])} fields x 4 karts, {rank_bad} mismatched")

    total_bad = delta_bad + lap_bad + rank_bad
    print(f"TOTAL mismatches: {total_bad}")
    return 0 if total_bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
