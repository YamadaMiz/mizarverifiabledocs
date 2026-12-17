<?php
/**
 * japanease language file
 *
 * @license    GPL 2 (http://www.gnu.org/licenses/gpl.html)
 * @author    Yamada, M. <yamadam@mizar.work>
 */

$lang['mizar_work_dir']  = 'Mizarの作業ディレクトリ（サブディレクトリTEXT, DICT, PRELを含む）';
$lang['mizar_share_dir'] = 'Mizarの共有ファイルディレクトリ';
$lang['mizar_exe_dir']   = 'Mizarの実行ファイルディレクトリ';

$lang['max_parallel'] = 'Wiki全体で同時に実行できる検証・グラフ生成の合計数（1～32）';
$lang['max_wait'] = '順番待ちの上限時間（秒、1～300）';
$lang['max_runtime'] = '検証・グラフ生成1件の実行時間の上限（秒、1～3600、miz2prelを含む）';

$lang['py_cmd'] = 'Python 3 の実行ファイル（空欄時は Linux で python3、Windows で python）';
$lang['resource_limits'] = '検証・グラフ生成のCPUとメモリを制限する（Linux・Windows、Python 3 が必要）';
$lang['cpu_percent'] = 'ジョブあたりのCPU使用率の目安（論理コア1個の10～100％）';
$lang['memory_mib'] = '外部プロセスごとのメモリ上限（64～8192 MiB、Linuxでは仮想アドレス空間）';
$lang['requests_per_minute'] = '直近60秒間の検証・グラフ生成の合計上限（ユーザーごと、未ログイン時はIPごと、1～600件）';
