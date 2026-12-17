#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
"""Single-use launcher for the fixed Mizar and graph commands selected by PHP."""
import os
import signal
import subprocess
import sys
import time


def run_linux(command, cpu, memory_mib):
    """One logical processor and a duty cycle per process group. No root required."""
    import resource

    # All descendants inherit the address-space limit, including Graphviz.
    maximum = memory_mib << 20
    soft, hard = resource.getrlimit(resource.RLIMIT_AS)
    for inherited in (soft, hard):
        if inherited != resource.RLIM_INFINITY:
            maximum = min(maximum, inherited)
    choices = sorted(os.sched_getaffinity(0))
    processor = choices[os.getpid() % len(choices)]

    def setup():
        os.sched_setaffinity(0, {processor})
        resource.setrlimit(resource.RLIMIT_AS, (maximum, maximum))

    stopping = False

    def cancel(signum, frame):
        nonlocal stopping
        stopping = True

    parent = os.getppid()
    signal.signal(signal.SIGTERM, cancel)
    signal.signal(signal.SIGINT, cancel)
    child = subprocess.Popen(command, start_new_session=True, preexec_fn=setup)
    try:
        # Control the whole group together. Charge any scheduling delay to
        # the active slice rather than giving the child extra duty cycles.
        while not stopping and os.getppid() == parent:
            start = time.monotonic()
            try:
                return child.wait(timeout=0.05 * cpu / 100)
            except subprocess.TimeoutExpired:
                pass
            if cpu < 100:
                os.killpg(child.pid, signal.SIGSTOP)
                active = time.monotonic() - start
                time.sleep(min(active * (100 - cpu) / cpu, 0.15))
                os.killpg(child.pid, signal.SIGCONT)
        return 124
    except ProcessLookupError:
        return child.wait()
    finally:
        if child.poll() is None:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait()


def apply_windows_limits(cpu: int, memory_mib: int) -> None:
    """Put this single-use launcher and its future children in a Windows Job."""
    import ctypes as c

    dword, size, handle = c.c_uint32, c.c_size_t, c.c_void_p
    if not 1 <= cpu <= 100 or not 0 < memory_mib <= (size(-1).value >> 20):
        raise ValueError("Limits outside the supported range")

    class Basic(c.Structure):
        _fields_ = [
            ("process_time", c.c_int64), ("job_time", c.c_int64),
            ("flags", dword), ("min_ws", size), ("max_ws", size),
            ("active", dword), ("affinity", size), ("priority", dword),
            ("scheduling", dword),
        ]

    class Extended(c.Structure):
        _fields_ = [
            ("basic", Basic), ("io", c.c_uint64 * 6),
            ("process_memory", size), ("job_memory", size),
            ("peak_process", size), ("peak_job", size),
        ]

    class Rate(c.Structure):
        _fields_ = [("flags", dword), ("rate", dword)]

    if c.sizeof(Extended) != (144 if c.sizeof(size) == 8 else 112):
        raise RuntimeError("Unsupported Windows Job Object layout")

    kernel = c.WinDLL("kernel32", use_last_error=True)

    def api(name, result, *args):
        fn = getattr(kernel, name)
        fn.restype, fn.argtypes = result, args
        return fn

    count = api("GetActiveProcessorCount", dword, c.c_ushort)(0xffff)
    if not count:
        raise c.WinError(c.get_last_error())
    current = api("GetCurrentProcess", handle)
    assign = api("AssignProcessToJobObject", c.c_int, handle, handle)
    configure = api("SetInformationJobObject", c.c_int, handle, c.c_int, c.c_void_p, dword)
    close = api("CloseHandle", c.c_int, handle)
    create = api("CreateJobObjectW", handle, c.c_void_p, c.c_wchar_p)
    limits = Extended()
    limits.basic.flags = 0x0100 | 0x2000  # PROCESS_MEMORY | KILL_ON_JOB_CLOSE
    limits.process_memory = memory_mib << 20
    # ENABLE | HARD_CAP, in 1/100 of a percent of total processor capacity.
    rate = Rate(0x01 | 0x04, max(1, cpu * 100 // count))
    job = create(None, None)  # Unnamed and non-inheritable.
    if not job:
        raise c.WinError(c.get_last_error())
    try:
        for kind, data in ((9, limits), (15, rate)):
            if not configure(job, kind, c.byref(data), c.sizeof(data)):
                raise c.WinError(c.get_last_error())
        if not assign(job, current()):
            raise c.WinError(c.get_last_error())
    except OSError:
        close(job)
        raise
    # Keep this raw HANDLE open. The OS closes it when the launcher exits.


def main():
    cpu, memory_mib = map(int, sys.argv[1:3])
    if not 10 <= cpu <= 100 or not 64 <= memory_mib <= 8192:
        raise ValueError("Invalid resource settings")
    command = sys.argv[3:]
    if command[0] == "--graph":
        command[0] = sys.executable
    if os.name == "nt":
        apply_windows_limits(cpu, memory_mib)
        # Only the configured Mizar program and generated local filenames
        # are passed here. Article text is read from the private workspace.
        if command[0].lower().endswith((".bat", ".cmd")):
            import re
            if not all(re.fullmatch(r"[-A-Za-z0-9_.\\/]+", value) for value in command[1:]):
                raise ValueError("Invalid Mizar command argument")
            cmd = os.path.join(os.environ["SystemRoot"], "System32", "cmd.exe")
            line = '"{}" /D /S /V:OFF /C ""{}" {}"'.format(cmd, command[0], " ".join(command[1:]))
            status = subprocess.call(line, executable=cmd)
        else:
            status = subprocess.call(command)
    elif sys.platform.startswith("linux"):
        status = run_linux(command, cpu, memory_mib)
    else:
        raise RuntimeError("Unsupported resource limits platform")
    return status if 0 <= status < 124 else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        print("Resource launcher failed: " + type(error).__name__, file=sys.stderr)
        sys.exit(125)
