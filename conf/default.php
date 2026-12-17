<?php
/**
 * Default settings for the Mizar Verifiable Docs Plugin
 *
 * @author Yamada, M. <yamadam@mizar.work>
 */

 /* Mizar 本体ディレクトリ */
$conf['mizar_work_dir']  = '/var/www/html/mizarwork/';
$conf['mizar_share_dir'] = '/usr/local/share/mizar/';
$conf['mizar_exe_dir']   = '/usr/local/bin/';

/* Python 実行パス（空ならシステム PATH の python を使用） */
$conf['py_cmd'] = '';  // 例 "C:\\venvs\\mizar\\Scripts\\python.exe"

$conf['max_parallel'] = 2;
$conf['max_wait'] = 30;
$conf['max_runtime'] = 60;

$conf['resource_limits'] = 1;
$conf['cpu_percent'] = 80;
$conf['memory_mib'] = 512;
$conf['requests_per_minute'] = 30;
