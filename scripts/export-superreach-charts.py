"""Export chart data from the evaluation artifacts (Python with mcap installed).

Usage: python scripts/export-superreach-charts.py /path/to/openyam-superreach-smooth
"""
import json
import math
import sys
from pathlib import Path

from mcap.reader import make_reader

ROOT = Path(sys.argv[1])
OUTPUT = Path(__file__).resolve().parents[1] / 'src/data/superreach'
HARDWARE = ROOT / 'real_hardware_mcap_n53_payload'
LOADS = ('0g', '500g', '1000g')
TASKS = ('reach', 'sweep', 'orbit')
DELAYS = (0, 10, 20, 30, 40)


def load(path):
    return json.loads(path.read_text())


def write(name, data):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / f'{name}.json').write_text(json.dumps(data, separators=(',', ':'), allow_nan=False) + '\n')


def export_hardware():
    summary = load(HARDWARE / 'summary.json')['runs']
    overview, traces = [], []
    for key in LOADS:
        run = summary[key]
        static, dynamic = run['static']['overall'], run['dynamic']['overall']
        overview.append({
            'static': [static['mean_tcp_err_mm'], static['p95_tcp_err_mm']],
            'dynamic': [dynamic['mean_tcp_err_mm'], dynamic['p95_tcp_err_mm']],
            'dz': static['mean_dz_mm'],
            'waypoints': [[w['label'], w['mean_tcp_err_mm']] for _, w in sorted(run['static']['per_waypoint'].items(), key=lambda pair: int(pair[0]))],
            'velocityRms': static['joint_vel_rms_rad_s'],
            'lagMs': dynamic['tracking_lag']['mean_lag_ms'],
        })
        rows = {task: [] for task in TASKS}
        recording, = HARDWARE.glob(f'n53_can_{key}_*.mcap')
        with recording.open('rb') as stream:
            for _, channel, message in make_reader(stream).iter_messages(topics=['/openyam/telemetry']):
                p = json.loads(message.data)
                if p['segment_type'] == 'dynamic' and p['phase'] == 'tracking':
                    rows[p['segment_name']].append(p)
        exported = []
        for task, points in rows.items():
            stats = run['dynamic']['per_trajectory'][task]
            assert len(points) == stats['samples'] == 300
            assert math.isclose(sum(p['tcp_err_mm'] for p in points) / len(points), stats['mean_tcp_err_mm'])
            assert all(a['t_s'] < b['t_s'] for a, b in zip(points, points[1:]))
            # Decimate by index without averaging, interpolating, or rounding samples.
            # Include both endpoints. Positions are converted from m to mm.
            sampled = points[::3] + points[-1:]
            exported.append([[p['t_s'] - points[0]['t_s'], p['tcp_err_mm'],
                              *[1000 * x for x in p['target_pos']], *[1000 * x for x in p['actual_pos']]]
                             for p in sampled])
        traces.append(exported)
    write('payload-summary', overview)
    write('payload-traces', traces)


def export_simulation():
    smooth, delay, goals = [load(ROOT / name / 'comparison.json')['arms'] for name in (
        'eval_n53_n54_n55_20k', 'eval_n56_n57_n58_20k', 'eval_n59_n60_n61_20k')]

    def row(arms, node):
        arm = arms[f'{node}@20k']
        return {
            'tail': [arm['sweep'][str(ms)]['tcp_tail_mean_mm'] for ms in DELAYS],
            'crossing': arm['diagnostic']['earliest_crossing_ms'],
            'noise': arm['diagnostic']['noise20_median_issued_mrad'],
            'jitter': arm['sweep']['20']['q_3_8hz_power_rad2'],
            'suiteMean': arm['equal_suite_mean_tcp_mm'],
        }

    write('ablations', {
        'delays': DELAYS,
        'coverage': [row(arms, node) for arms, node in [(delay, n) for n in ('N53', 'N56', 'N57', 'N58')] + [(smooth, 'N42')]],
        'smoothness': [row(smooth, n) for n in ('N54', 'N53', 'N50')],
        'goals': [row(goals, n) for n in ('N53', 'N59', 'N60', 'N61')],
    })


export_hardware()
export_simulation()
