<?php
/**
 * Options for the Mizar Verifiable Docs Plugin
 *
 * @author Yamada, M. <yamadam@mizar.work>
 */

 $meta['mizar_work_dir'] = array('string');
 $meta['mizar_share_dir'] = array('string');
 $meta['mizar_exe_dir'] = array('string');

$meta['py_cmd']     = array('string');

$meta['max_parallel'] = ['numeric', 'min' => 1, 'max' => 32];
$meta['max_wait'] = ['numeric', 'min' => 1, 'max' => 300];
$meta['max_runtime'] = ['numeric', 'min' => 1, 'max' => 3600];

$meta['resource_limits'] = ['onoff'];
$meta['cpu_percent'] = ['numeric', 'min' => 10, 'max' => 100];
$meta['memory_mib'] = ['numeric', 'min' => 64, 'max' => 8192];
$meta['requests_per_minute'] = ['numeric', 'min' => 1, 'max' => 600];
