#!/usr/bin/env python3
import sys
import os
import time
import json
import subprocess

def find_all_pids(root_pid):
    pids = {root_pid}
    queue = [root_pid]
    while queue:
        curr = queue.pop(0)
        try:
            # Check /proc/<curr>/task/*/children
            task_dir = f"/proc/{curr}/task"
            if os.path.exists(task_dir):
                for tid in os.listdir(task_dir):
                    cpath = f"{task_dir}/{tid}/children"
                    if os.path.isfile(cpath):
                        with open(cpath, "r") as f:
                            for child_str in f.read().split():
                                if child_str.isdigit():
                                    cpid = int(child_str)
                                    if cpid not in pids:
                                        pids.add(cpid)
                                        queue.append(cpid)
        except Exception:
            pass
    return list(pids)

def sample_pids_memory(pids):
    total_rss_kb = 0
    total_pss_kb = 0
    total_uss_kb = 0
    per_pid = {}
    for pid in pids:
        rollup = f"/proc/{pid}/smaps_rollup"
        comm_file = f"/proc/{pid}/comm"
        if not os.path.isfile(rollup):
            continue
        try:
            comm = "unknown"
            if os.path.isfile(comm_file):
                with open(comm_file, "r") as f:
                    comm = f.read().strip()
            rss = 0
            pss = 0
            uss = 0
            with open(rollup, "r") as f:
                for line in f:
                    if line.startswith("Rss:"):
                        rss = int(line.split()[1])
                    elif line.startswith("Pss:"):
                        pss = int(line.split()[1])
                    elif line.startswith("Private_Clean:") or line.startswith("Private_Dirty:"):
                        uss += int(line.split()[1])
            total_rss_kb += rss
            total_pss_kb += pss
            total_uss_kb += uss
            per_pid[pid] = {"comm": comm, "rss_kb": rss, "pss_kb": pss, "uss_kb": uss}
        except Exception:
            continue
    return total_rss_kb, total_pss_kb, total_uss_kb, per_pid

def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ["--output", "-o"]:
        print("Usage: sample_memory.py -o <output.json> <command...>")
        sys.exit(1)

    out_file = sys.argv[2]
    cmd = sys.argv[3:]

    start_time = time.time()
    proc = subprocess.Popen(cmd)
    root_pid = proc.pid

    peak_rss = 0
    peak_pss = 0
    peak_uss = 0
    last_rss = 0
    last_pss = 0
    last_uss = 0
    last_breakdown = {}
    samples = 0

    while True:
        ret = proc.poll()
        pids = find_all_pids(root_pid)
        rss, pss, uss, breakdown = sample_pids_memory(pids)
        if rss > 0:
            samples += 1
            last_rss = rss
            last_pss = pss
            last_uss = uss
            last_breakdown = breakdown
            if rss > peak_rss:
                peak_rss = rss
            if pss > peak_pss:
                peak_pss = pss
            if uss > peak_uss:
                peak_uss = uss

        if ret is not None:
            break
        time.sleep(0.08)

    duration = time.time() - start_time

    result = {
        "command": cmd,
        "exit_code": proc.returncode,
        "duration_sec": round(duration, 3),
        "samples_count": samples,
        "memory_mb": {
            "peak_rss": round(peak_rss / 1024.0, 2),
            "peak_pss": round(peak_pss / 1024.0, 2),
            "peak_uss": round(peak_uss / 1024.0, 2),
            "final_rss": round(last_rss / 1024.0, 2),
            "final_pss": round(last_pss / 1024.0, 2),
            "final_uss": round(last_uss / 1024.0, 2),
        },
        "final_process_breakdown": [
            {
                "pid": pid,
                "name": info["comm"],
                "rss_mb": round(info["rss_kb"] / 1024.0, 2),
                "pss_mb": round(info["pss_kb"] / 1024.0, 2),
                "uss_mb": round(info["uss_kb"] / 1024.0, 2),
            }
            for pid, info in last_breakdown.items()
        ]
    }

    os.makedirs(os.path.dirname(os.path.abspath(out_file)), exist_ok=True)
    with open(out_file, "w") as f:
        json.dump(result, f, indent=2)

    print(f"[sample_memory] Sampled {samples} times. Peak RSS: {result['memory_mb']['peak_rss']} MB, Peak PSS: {result['memory_mb']['peak_pss']} MB, Peak USS: {result['memory_mb']['peak_uss']} MB. Saved to {out_file}")

if __name__ == "__main__":
    main()
