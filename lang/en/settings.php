<?php
/**
 * english language file
 *
 * @license    GPL 2 (http://www.gnu.org/licenses/gpl.html)
 * @author    Yamada, M. <yamadam@mizar.work>
 */

 $lang['mizar_work_dir'] = 'Mizar work directory (includes subdirectories like TEXT, DICT, and PREL)';
 $lang['mizar_share_dir'] = 'Mizar shared files directory';
 $lang['mizar_exe_dir'] = 'Mizar executables directory';

$lang['max_parallel'] = 'Maximum simultaneous verification and graph jobs per wiki (1–32)';
$lang['max_wait'] = 'Maximum time in the queue (seconds, 1–300)';
$lang['max_runtime'] = 'Maximum runtime per verification or graph, including miz2prel (seconds, 1–3600)';

$lang['py_cmd'] = 'Python 3 executable (default python3 on Linux, python on Windows)';
$lang['resource_limits'] = 'Limit CPU and memory for verification and graphs (Linux or Windows, requires Python 3)';
$lang['cpu_percent'] = 'CPU target per job (10–100% of one logical processor)';
$lang['memory_mib'] = 'Memory limit per external process (64–8192 MiB, virtual address space on Linux)';
$lang['requests_per_minute'] = 'Combined verification and graph requests per user in the last 60 seconds (per IP for visitors, 1–600)';
