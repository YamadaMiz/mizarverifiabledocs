<?php
// SPDX-License-Identifier: GPL-2.0-or-later
// SPDX-FileCopyrightText: 2024-2025 Yamada, M.
// DokuWiki Plugin Mizar Verifiable Docs (Action Component)

use dokuwiki\Extension\ActionPlugin;
use dokuwiki\Extension\EventHandler;
use dokuwiki\Extension\Event;
use splitbrain\PHPArchive\Zip;


class action_plugin_mizarverifiabledocs extends ActionPlugin
{
    /* ===================== Register ===================== */

    public function register(EventHandler $controller)
    {
        $controller->register_hook('AJAX_CALL_UNKNOWN', 'BEFORE', $this, 'handle_ajax_call');
        $controller->register_hook('TPL_CONTENT_DISPLAY', 'BEFORE', $this, 'handle_tpl_content_display');
    }

    public function handle_tpl_content_display(Event $event, $_param)
    {
        global $INFO;
        if (!is_string($event->data)) return;

        $html = $event->data;
        if (strpos($html, 'mizarWrapper') !== false && strpos($html, 'id="hideAllButton"') === false) {
            // The toolbar is added after rendering, outside the shared XHTML cache.
            $revision = (int)($INFO['rev'] ?? 0);
            $version = $revision ?: (int)($INFO['lastmod'] ?? 0);
            // Match the date and time in DokuWiki's revision history.
            $revisionAttr = $revision > 0 ? ' data-mizar-revision-date="' . hsc(dformat($revision)) . '"' : '';
            // Allow a reversible upgrade from the standalone preview without double binding.
            $legacyLinks = is_file(DOKU_PLUGIN . 'mizarprooflinks/script.js') && !plugin_isdisabled('mizarprooflinks')
                ? ' data-mizar-legacy-links="1"' : '';
            $buttonHtml = '<div class="hideAllContainer" data-mizar-version="' . $version
                        . '"' . $revisionAttr . $legacyLinks . ' data-mizar-token="' . hsc(getSecurityToken()) . '">'
                        . '<button id="hideAllButton" class="hide-all-button">Hide All</button>'
                        . '<button id="showAllButton" class="hide-all-button" style="display:none;">Show All</button>'
                        . '<button id="resetAllButton" class="reset-all-button">Reset All</button>'
                        . '</div>';
            $event->data = $buttonHtml . $html;
        }
    }

    public function handle_ajax_call(Event $event, $param)
    {
        unset($param);
        if (in_array($event->data, ['source_compile', 'view_compile', 'view_graph'], true)) {
            try {
                $this->checkRequestRate();
            } catch (RuntimeException $e) {
                $event->preventDefault(); $event->stopPropagation();
                http_response_code(503);
                $this->sendAjaxResponse(false, $e->getMessage());
                return;
            }
        }
        switch ($event->data) {
            case 'clear_temp_files':
                $event->preventDefault(); $event->stopPropagation();
                $this->sendAjaxResponse(true, 'Temporary files are managed per verification'); break;

            case 'source_compile':
                $event->preventDefault(); $event->stopPropagation();
                $this->handleSourceCompileRequest(); break;

            case 'source_sse':
                $event->preventDefault(); $event->stopPropagation();
                $this->handleStream('source'); break;

            case 'view_compile':
                $event->preventDefault(); $event->stopPropagation();
                $this->handleViewCompileRequest(); break;

            case 'view_sse':
                $event->preventDefault(); $event->stopPropagation();
                $this->handleStream('view'); break;

            case 'create_combined_file':
                $event->preventDefault(); $event->stopPropagation();
                $this->handle_create_combined_file(); break;

            case 'mizar_download_zip':
                $event->preventDefault(); $event->stopPropagation();
                $this->downloadArticleZip(); break;

            case 'view_graph':
                $event->preventDefault(); $event->stopPropagation();
                $this->handleViewGraphRequest(); break;
        }
    }

    /* ===================== Helpers ===================== */

    private function isWindows(): bool {
        return strncasecmp(PHP_OS, 'WIN', 3) === 0;
    }

    /** 設定→未設定なら htdocs(= DOKU_INC の1つ上) 相対にフォールバックして正規化 */
    private function resolvePaths(): array
    {
        // DokuWiki ルート（末尾スラッシュなしに正規化）
        $dokuroot = rtrim(realpath(DOKU_INC), '/\\');

        // htdocs を「dokuwiki の 1つ上」から求める
        $htdocs = realpath($dokuroot . DIRECTORY_SEPARATOR . '..');
        if ($htdocs === false) $htdocs = dirname($dokuroot);

        $defM = $htdocs . DIRECTORY_SEPARATOR . 'MIZAR';
        $defW = $htdocs . DIRECTORY_SEPARATOR . 'work';

        // 設定値取得（空ならフォールバック）。相対指定が来たら htdocs 基準に解決
        $exe   = trim((string)$this->getConf('mizar_exe_dir'));
        $share = trim((string)$this->getConf('mizar_share_dir'));
        $work  = trim((string)$this->getConf('mizar_work_dir'));

        $isAbs = function(string $p): bool {
            // Windowsドライブ/UNC/Unix ざっくり対応
            $p = str_replace(chr(92), '/', $p);
            return $p !== '' && (preg_match('~^[A-Za-z]:[\\/]|^\\\\\\\\|^/~', $p) === 1);
        };

        if ($exe   !== '' && !$isAbs($exe))   $exe   = $htdocs . DIRECTORY_SEPARATOR . $exe;
        if ($share !== '' && !$isAbs($share)) $share = $htdocs . DIRECTORY_SEPARATOR . $share;
        if ($work  !== '' && !$isAbs($work))  $work  = $htdocs . DIRECTORY_SEPARATOR . $work;

        $exe   = rtrim($exe   ?: $defM, '/\\');
        $share = rtrim($share ?: $defM, '/\\');
        $work  = rtrim($work  ?: $defW, '/\\');

        return ['exe' => $exe, 'share' => $share, 'work' => $work];
    }

    /** exeDir 直下 or exeDir\bin から実行ファイルを探す（.exe/.bat/.cmd 対応） */
    private function findExe(string $exeDir, string $name): ?string
    {
        if ($this->isWindows()) {
            $candidates = [
                "$exeDir\\$name.exe",          "$exeDir\\bin\\$name.exe",
                "$exeDir\\$name.bat",          "$exeDir\\bin\\$name.bat",
                "$exeDir\\$name.cmd",          "$exeDir\\bin\\$name.cmd",
                "$exeDir\\windows\\bin\\$name.exe",
                "$exeDir\\win\\bin\\$name.exe",
            ];
        } else {
            $candidates = [
                "$exeDir/$name",               "$exeDir/bin/$name",
            ];
        }
        foreach ($candidates as $p) {
            if (is_file($p)) return $p;
        }
        return null;
    }

    /** 出力をUTF-8へ（WinはSJIS-WIN想定） */
    private function outUTF8(string $s): string
    {
        return $this->isWindows() ? mb_convert_encoding($s, 'UTF-8', 'SJIS-WIN') : $s;
    }

    // Share a rolling 60-second budget across the three expensive actions.
    // Count admission requests once, never the subsequent SSE connection.
    private function checkRequestRate(): void
    {
        $limit = $this->limit('requests_per_minute', 30, 600);
        $user = (string)($_SERVER['REMOTE_USER'] ?? '');
        $client = $user !== '' ? 'u:' . $user : 'i:' . ($_SERVER['REMOTE_ADDR'] ?? 'local');
        $key = hash('sha256', $client);
        $root = $this->jobRoot();
        // A bounded set of files. Drop expired timestamps on each bucket visit.
        $file = $root . '/rate-' . substr($key, 0, 2) . '.json';
        $fp = @fopen($file, 'c+b');
        if (!$fp || !flock($fp, LOCK_EX)) throw new RuntimeException('Cannot check request rate');
        try {
            $now = microtime(true);
            $raw = stream_get_contents($fp);
            $all = $raw === '' ? [] : json_decode($raw, true);
            if (!is_array($all)) throw new RuntimeException('Cannot read request rate');
            foreach ($all as $hash => $times) {
                $recent = array_values(array_filter($times, static fn($n) => $n > $now - 60));
                if ($recent) $all[$hash] = $recent;
                else unset($all[$hash]);
            }
            $times = $all[$key] ?? [];
            if (count($times) >= $limit) {
                $retry = max(1, (int)ceil(60 + $times[count($times) - $limit] - $now));
            } else {
                $all[$key][] = $now;
                $json = json_encode($all);
                if (!rewind($fp) || fwrite($fp, $json) !== strlen($json) ||
                    !ftruncate($fp, strlen($json)) || !fflush($fp)) {
                    throw new RuntimeException('Cannot store request rate');
                }
            }
        } finally {
            fclose($fp);
        }
        if (isset($retry)) {
            http_response_code(429);
            header('Retry-After: ' . $retry);
            $this->sendAjaxResponse(false, 'Too many requests', ['retryAfter' => $retry]);
        }
    }

    private function jobRoot(): string
    {
        $root = dirname(metaFN('mizarverifiabledocs', '.meta')) . '/.mvd';
        $this->ensureDirectory($root);
        return $root;
    }

    private function pythonCommand(): array
    {
        $py = trim((string)$this->getConf('py_cmd'));
        if ($py === '') return [$this->isWindows() ? 'python' : 'python3'];
        if (preg_match('/^py(?:\.exe)?\s+(-3(?:\.[0-9]+)?)$/i', $py, $match)) {
            return ['py', $match[1]];
        }
        return [trim($py, '"')];
    }

    private function useResourceLimits(): bool
    {
        return (bool)($this->getConf('resource_limits') ?? true);
    }

    // Use a file for process output: on Windows a blocking pipe can prevent
    // PHP from noticing that a quiet verifier has exceeded the deadline.
    private function openProcess(string $exeOrBat, array $args, string $cwd, string $log): array
    {
        $graph = $exeOrBat === '--graph';
        $des = $graph
            ? [1 => ['file', $cwd . '/graph.svg', 'wb'], 2 => ['file', $log, 'wb']]
            : [1 => ['file', $log, 'wb'], 2 => ['redirect', 1]];
        $group = false;
        $limited = $this->useResourceLimits();
        if ($limited) {
            $cpu = max(10, $this->limit('cpu_percent', 80, 100));
            $memory = max(64, $this->limit('memory_mib', 512, 8192));
            $cmd = array_merge($this->pythonCommand(), [
                '-S', __DIR__ . '/script/mizar_limits.py', (string)$cpu, (string)$memory, $exeOrBat
            ], $args);
        } else {
            $cmd = array_merge($graph ? $this->pythonCommand() : [$exeOrBat], $args);
            if ($this->isWindows() && preg_match('/\.(bat|cmd)$/i', $exeOrBat)) {
                $cmd = 'cmd.exe /D /C "' . '"' . $exeOrBat . '"';
                foreach ($args as $arg) $cmd .= ' ' . escapeshellarg($arg);
                $cmd .= '"';
            } elseif (!$this->isWindows() && is_executable('/usr/bin/setsid')) {
                array_unshift($cmd, '/usr/bin/setsid');
                $group = true;
            }
        }
        $proc = @proc_open($cmd, $des, $pipes, $cwd, null, ['bypass_shell' => true]);
        if (!is_resource($proc)) throw new RuntimeException('Cannot start process', $limited ? 503 : 0);
        return [$proc, $group];
    }

    // miz2prel may launch helpers. Stop its process tree where available.
    private function stopProcess($proc, bool $group): void
    {
        $state = proc_get_status($proc);
        if (!$state['running']) return;
        if (!$this->isWindows() && $this->useResourceLimits()) {
            // Let the supervisor tear down the child group, even during a CPU pause.
            @proc_terminate($proc, 15);
            for ($i = 0; $i < 30; $i++) {
                usleep(20000);
                if (!proc_get_status($proc)['running']) return;
            }
        }
        $pid = (int)$state['pid'];
        $cmd = null;
        if ($pid > 1 && $this->isWindows()) {
            $cmd = [getenv('SystemRoot') . '/System32/taskkill.exe', '/T', '/F', '/PID', (string)$pid];
        } elseif ($pid > 1 && $group) {
            if (function_exists('posix_kill')) @posix_kill(-$pid, 9);
            elseif (is_executable('/bin/kill')) $cmd = ['/bin/kill', '-KILL', '--', '-' . $pid];
        }
        if ($cmd) {
            $null = $this->isWindows() ? 'NUL' : '/dev/null';
            $kill = @proc_open($cmd, [1 => ['file', $null, 'w'], 2 => ['redirect', 1]], $pipes, null, null,
                ['bypass_shell' => true]);
            if (is_resource($kill)) proc_close($kill);
        }
        @proc_terminate($proc, 9);
    }

    private function streamLine(string $tool, string $raw, array &$versions): void
    {
        $parts = explode("\r", rtrim($this->outUTF8($raw), "\r\n"));
        $line = end($parts);
        if ($tool === 'verifier' &&
            preg_match('/^Verifier\b.*?\bMizar Ver\.\s+([0-9]+\.[0-9]+\.[0-9]+)(?=\s|$)/i', $line, $match)) {
            $versions['mizar'] = $match[1];
            unset($versions['mizarFromIni']);
        }
        echo "data: " . $line . "\n\n";
    }

    private function executeTool(string $exe, string $tool, array $args, string $work,
                                 array &$versions, float $deadline): int
    {
        $this->checkTime($deadline);
        $graph = $tool === 'graph';
        $memoryError = false;
        $log = $work . '/' . $tool . '.log';
        [$proc, $group] = $this->openProcess($exe, $args, $work, $log);
        $stream = null;
        $finished = false;
        try {
            $stream = @fopen($log, 'rb');
            if (!$stream) throw new RuntimeException('Cannot read Mizar log');
            $partial = '';
            $pulse = hrtime(true) + 3e9;
            while (true) {
                $this->checkTime($deadline);
                $state = proc_get_status($proc);
                // Capture the first terminal status. On PHP < 8.3 later calls may return -1.
                $finished = !$state['running'];
                do {
                    $this->checkTime($deadline);
                    $data = fread($stream, 65536);
                    if ($data === false) throw new RuntimeException('Cannot read Mizar log');
                    if ($data !== '') {
                        $lines = explode("\n", $partial . $data);
                        $partial = array_pop($lines);
                        foreach ($lines as $line) {
                            if (preg_match('/MemoryError|out of memory|cannot allocate memory|run.?time error 203/i', $line)) {
                                $memoryError = true;
                            }
                            if (!$graph) $this->streamLine($tool, $line, $versions);
                        }
                    }
                } while (strlen($data) === 65536);
                if (!$graph && $finished && $partial !== '') $this->streamLine($tool, $partial, $versions);
                if (!$graph && hrtime(true) >= $pulse) {
                    echo ": keepalive\n\n";
                    $pulse = hrtime(true) + 3e9;
                }
                if (!$graph) { @ob_flush(); @flush(); }
                if ($finished) break;
                usleep(40000);
                fseek($stream, 0, SEEK_CUR); // clear EOF after the child appends more output
            }
        } finally {
            if (!$finished) $this->stopProcess($proc, $group);
            if ($stream) fclose($stream);
            $exit = proc_close($proc);
        }
        $status = $state['exitcode'] >= 0 ? $state['exitcode'] : $exit;
        if ($this->useResourceLimits()) {
            if (in_array($status, [125, 126, 127], true)) {
                throw new RuntimeException('Cannot start the resource launcher', 503);
            }
            if ($memoryError && $status !== 0) throw new RuntimeException('Memory allocation failed', 507);
        }
        return $status;
    }

    /* ===================== Source ===================== */

    // Verification and ZIP export must see the exact same vocabulary names and bytes.
    private function pageVocabularies($text): array
    {
        if (!preg_match_all('~^<code text ([a-zA-Z0-9_]{1,8})\.voc>[ \t]*\r?\n(.*?)^</code>[ \t]*\r?$~ms', $text, $matches, PREG_SET_ORDER)) {
            return [];
        }
        $vocabs = [];
        foreach ($matches as $match) {
            $name = strtolower($match[1]);
            if (isset($vocabs[$name]) || strlen($match[2]) > 65536 || strpos($match[2], "\0") !== false) {
                throw new RuntimeException('Invalid or duplicate vocabulary: ' . $name);
            }
            $vocabs[$name] = $match[2];
        }
        ksort($vocabs);
        return $vocabs;
    }

    private function vocabularyWork($page, $text)
    {
        $vocabs = $this->pageVocabularies($text);
        if (!$vocabs) return $this->resolvePaths()['work'];
        // Immutable vocabulary versions also keep concurrent revisions separate.
        $work = dirname(metaFN($page, '.meta')) . '/.mizar-work/' . hash('sha256', $page . serialize($vocabs));
        foreach (['dict', 'prel', 'TEXT'] as $part) {
            $dir = $work . '/' . $part;
            if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
                throw new RuntimeException('Cannot create Mizar work directory');
            }
        }
        foreach ($vocabs as $name => $body) {
            $dest = $work . '/dict/' . $name . '.voc';
            if (is_file($dest)) continue;
            $tmp = tempnam($work . '/dict', 'voc');
            if (!$tmp || file_put_contents($tmp, $body) !== strlen($body) ||
                (!@rename($tmp, $dest) && !is_file($dest))) {
                if ($tmp) @unlink($tmp);
                throw new RuntimeException('Cannot save vocabulary');
            }
            if (is_file($tmp)) unlink($tmp);
        }
        return $work;
    }

    private function handleSourceCompileRequest()
    {
        global $INPUT;
        $pageContent = $INPUT->post->str('content');
        $mizarData = $this->extractMizarContent($pageContent);

        if ($mizarData === null) { $this->sendAjaxResponse(false, 'Mizar content not found'); return; }
        if (isset($mizarData['error'])) { $this->sendAjaxResponse(false, $mizarData['error']); return; }

        $page = cleanID($INPUT->post->str('id'));
        $work = $this->resolvePaths()['work'];
        if ($page === '' || !checkSecurityToken() || auth_quickaclcheck($page) < AUTH_EDIT) {
            $this->sendAjaxResponse(false, 'Page edit permission required');
        }
        if (strpos($pageContent, '.voc>') !== false) {
            try { $work = $this->vocabularyWork($page, $pageContent); }
            catch (RuntimeException $e) { $this->sendAjaxResponse(false, $e->getMessage()); }
        }
        $this->queueJob('source', $work, $mizarData['content'], $mizarData['fileName']);
    }

    /* ===================== View ===================== */

    // Both verification and ZIP export must use the revision shown in the browser.
    // An unavailable revision must never silently select another vocabulary.
    private function displayedPageText(string $page, int &$revision = 0): string
    {
        global $INPUT;
        if ($page === '' || auth_quickaclcheck($page) < AUTH_READ) {
            http_response_code(403);
            $this->sendAjaxResponse(false, 'Page read permission required');
        }
        $version = $INPUT->post->int('version');
        $file = wikiFN($page);
        $rev = $version === (int)@filemtime($file) ? '' : $version;
        if ($version > 0 && (!$rev || actionOK('revisions')) && page_exists($page, $rev)) {
            $text = rawWiki($page, $rev);
            // A save during the read can replace the current page.
            clearstatcache(true, $file);
            if (is_string($text) && $text !== '' && ($rev || (int)@filemtime($file) === $version)) {
                $revision = (int)$rev;
                return $text;
            }
        }
        http_response_code(409);
        $this->sendAjaxResponse(false, 'Page version unavailable. Reload the page.');
    }

    private function handleViewCompileRequest()
    {
        global $INPUT;
        $content = $INPUT->post->str('content');
        $page = cleanID($INPUT->post->str('id'));
        // A page that was current when opened may have been archived since.
        $revision = 0;
        $text = $this->displayedPageText($page, $revision);
        try { $work = $this->vocabularyWork($page, $text); }
        catch (RuntimeException $e) { http_response_code(400); $this->sendAjaxResponse(false, $e->getMessage()); }
        $this->queueJob('view', $work, $content, null, $revision);
    }

    // A one-use ticket ties each event stream to the exact submitted text.
    private function queueJob($kind, $work, $content, $filename = null, int $revision = 0)
    {
        if (trim($content) === '') $this->sendAjaxResponse(false, 'Empty Mizar article');
        if (session_status() !== PHP_SESSION_ACTIVE) session_start();
        $jobs = $_SESSION['mizar_jobs'] ?? [];
        foreach ($jobs as $key => $job) {
            if ($job['expires'] < time()) unset($jobs[$key]);
        }
        if (count($jobs) >= 16) $this->sendAjaxResponse(false, 'Too many pending requests');
        $ticket = bin2hex(random_bytes(16));
        $jobs[$ticket] = [
            'kind' => $kind, 'work' => $work, 'content' => $content,
            'filename' => $filename, 'expires' => time() + 120
        ];
        $_SESSION['mizar_jobs'] = $jobs;
        session_write_close();
        $data = ['ticket' => $ticket];
        if ($revision > 0) $data['revisionDate'] = dformat($revision);
        $this->sendAjaxResponse(true, 'Ready', $data);
    }

    private function handleStream(string $kind)
    {
        global $INPUT;
        if (session_status() !== PHP_SESSION_ACTIVE) session_start();
        $ticket = $INPUT->get->str('ticket', '');
        $job = $_SESSION['mizar_jobs'][$ticket] ?? null;
        unset($_SESSION['mizar_jobs'][$ticket]);
        session_write_close();
        header('Content-Type: text/event-stream');
        header('Cache-Control: no-store, no-cache');
        header('X-Accel-Buffering: no');
        $success = false;
        $wait = $this->limit('max_wait', 30, 300);
        $runtime = $this->limit('max_runtime', 60, 3600);
        $result = [];
        $previousAbort = ignore_user_abort(true);
        if (function_exists('set_time_limit')) @set_time_limit($wait + $runtime + 15);
        try {
            if (!$job || $job['kind'] !== $kind || $job['expires'] < time()) {
                throw new RuntimeException('Request expired. Please retry.');
            }
            $success = $this->verifyJob($job, $result, $wait, $runtime);
        } catch (RuntimeException $e) {
            $limit = $this->limitInfo($e->getCode(), $wait, $runtime);
            if ($limit) {
                $result += $limit;
            } else {
                echo "data: ERROR: " . $e->getMessage() . "\n\n";
            }
        } finally {
            ignore_user_abort((bool)$previousAbort);
        }
        $result['success'] = $success;
        echo "event: end\ndata: " . json_encode($result) . "\n\n";
        @ob_flush(); @flush();
    }

    /** Graph work shares the verification queue and its limits, but returns JSON. */
    private function handleViewGraphRequest()
    {
        global $INPUT;
        $content = $INPUT->post->str('content', '');
        if ($content === '') { $this->sendAjaxResponse(false, 'Empty content'); return; }
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        $wait = $this->limit('max_wait', 30, 300);
        $runtime = $this->limit('max_runtime', 60, 3600);
        $previousAbort = ignore_user_abort(true);
        if (function_exists('set_time_limit')) @set_time_limit($wait + $runtime + 15);
        $slot = null;
        $created = false;
        $failure = null;
        try {
            $root = $this->jobRoot();
            [$slot] = $this->reserve($root, null, true, $wait);
            $deadline = hrtime(true) + $runtime * 1e9;
            $work = $root . '/j' . bin2hex(random_bytes(10));
            if (!@mkdir($work, 0700)) throw new RuntimeException('Cannot create graph workspace');
            $created = true;
            if (@file_put_contents($work . '/article.miz', $content) !== strlen($content)) {
                throw new RuntimeException('Cannot write graph input');
            }
            $versions = [];
            $args = [__DIR__ . '/script/miz2svg.py', 'article.miz'];
            $status = $this->executeTool('--graph', 'graph', $args, $work, $versions, $deadline);
            $svg = $status === 0 ? @file_get_contents($work . '/graph.svg') : false;
            if (!$svg || !preg_match('/^\s*<svg\b/', $svg)) throw new RuntimeException('Graph unavailable');
        } catch (RuntimeException $e) {
            $failure = $e;
        } finally {
            if ($created) $this->removeWorkspace($work);
            if ($slot) fclose($slot);
            ignore_user_abort((bool)$previousAbort);
        }
        if ($failure) {
            $this->sendAjaxResponse(false, $failure->getMessage(), [
                'limit' => $this->limitInfo($failure->getCode(), $wait, $runtime)
            ]);
            return;
        }
        $this->sendAjaxResponse(true, 'success', ['svg' => $svg]);
    }

    private function limitInfo(int $code, int $wait, int $runtime): ?array
    {
        switch ($code) {
            case 408: return ['limit' => 'runtime', 'seconds' => $runtime];
            case 429: return ['limit' => 'wait', 'seconds' => $wait];
            case 507: return ['limit' => 'memory', 'mib' => $this->limit('memory_mib', 512, 8192)];
            case 503: return ['limit' => 'launcher'];
            default: return null;
        }
    }

    /* ===================== Content utils ===================== */

    private function extractMizarContent($pageContent)
    {
        $pattern = '/<mizar\s+([^>]+)>(.*?)<\/mizar>/s';
        preg_match_all($pattern, $pageContent, $m, PREG_SET_ORDER);
        if (empty($m)) return null;

        $fn   = trim($m[0][1]);
        $stem = preg_replace('/\.miz$/i', '', $fn);
        if (!$this->isValidFileName($stem)) {
            return ['error' => "Invalid file name: '{$stem}'. Only letters, numbers, and underscores (_) are allowed."];
        }

        $combined = '';
        foreach ($m as $mm) {
            $cur = preg_replace('/\.miz$/i', '', trim($mm[1]));
            if ($cur !== $stem) return ['error' => "File name mismatch in <mizar> tags: '{$stem}' and '{$cur}'"];
            if (!$this->isValidFileName($cur)) return ['error' => "Invalid file name: '{$cur}'. Only letters, numbers, and underscores (_) are allowed."];
            $combined .= trim($mm[2]) . "\n";
        }
        return ['fileName' => $stem . '.miz', 'content' => $combined];
    }

    private function isValidFileName($fileName)
    {
        return (bool)preg_match('/^[A-Za-z0-9_]+$/', $fileName);
    }

    /** Report only validated release numbers from this job's MIZFILES. */
    private function installedVersions(string $share): array
    {
        $versions = ['mizar' => null, 'mml' => null];
        $path = $share . DIRECTORY_SEPARATOR . 'mml.ini';
        if (!function_exists('parse_ini_file') || !@is_file($path) || !@is_readable($path)) {
            return $versions;
        }
        // RAW preserves version components such as "5.90". Metadata is optional.
        $ini = @parse_ini_file($path, true, INI_SCANNER_RAW);
        if (!is_array($ini)) return $versions;
        $read = static function ($field, string $pattern): ?string {
            return is_string($field) && preg_match($pattern, trim($field)) ? trim($field) : null;
        };
        $number = '/^[0-9]{1,9}$/D';
        $mml = $read($ini['MML']['MMLVersion'] ?? null, '/^[0-9]{1,9}\.[0-9]{1,9}$/D');
        $count = $read($ini['MML']['NumberOfArticles'] ?? null, $number);
        if ($mml !== null && $count !== null) $versions['mml'] = "$mml.$count";

        // A makeenv failure may stop the job before the verifier starts.
        $parts = [];
        foreach (['MizarReleaseNbr', 'MizarVersionNbr', 'MizarVariantNbr'] as $key) {
            $part = $read($ini['Mizar verifier'][$key] ?? null, $number);
            if ($part === null) return $versions;
            $parts[] = $part;
        }
        $versions['mizar'] = implode('.', $parts);
        $versions['mizarFromIni'] = true;
        return $versions;
    }

    // One admission queue per wiki, including pages with their own vocabulary.
    private function limit(string $key, int $default, int $max): int
    {
        $n = (int)$this->getConf($key);
        return $n > 0 ? min($n, $max) : $default;
    }

    private function ensureDirectory(string $dir): void
    {
        if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
            throw new RuntimeException('Cannot create Mizar work directory');
        }
    }

    private function tryLock(string $path, int $mode = LOCK_EX)
    {
        $fp = @fopen($path, $this->isWindows() ? 'c+b' : 'c+be');
        if (!$fp) throw new RuntimeException('Cannot open Mizar lock file');
        if (flock($fp, $mode | LOCK_NB)) return $fp;
        fclose($fp);
        return null;
    }

    private function sendState(string $event, int $position = 0): void
    {
        echo "event: $event\ndata: $position\n\n";
        @ob_flush(); @flush();
    }

    // Locked queue markers let a later worker reclaim an abandoned position.
    // Never hold the scheduler lock during a tool run, sleep or network flush.
    private function reserve(string $root, ?string $base, bool $view, int $wait): array
    {
        $slots = $this->limit('max_parallel', 2, 32);
        $until = hrtime(true) + $wait * 1e9;
        $marker = $ticket = $shown = null;
        $pulse = 0;
        try {
            while (hrtime(true) < $until) {
                if (connection_aborted()) throw new RuntimeException('Connection closed');
                $gate = $this->tryLock($root . '/queue.lock');
                if (!$gate) { usleep(20000); continue; }
                $position = 1;
                try {
                    if (!$ticket) {
                        $marker = sprintf('q%020.0f-', microtime(true) * 1e6) . bin2hex(random_bytes(8));
                        $ticket = $this->tryLock($root . '/' . $marker);
                        if (!$ticket) throw new RuntimeException('Cannot reserve queue position');
                    }
                    foreach (scandir($root) as $entry) {
                        if ($entry === $marker) break;
                        if (!preg_match('/^q[0-9]{20}-[a-f0-9]{16}$/D', $entry)) continue;
                        $file = $root . '/' . $entry;
                        // A timed-out waiter may already have removed its marker.
                        $older = @fopen($file, 'r+b');
                        if (!$older) continue;
                        $stale = flock($older, LOCK_EX | LOCK_NB);
                        fclose($older);
                        if ($stale) @unlink($file);
                        else $position++;
                    }
                    if ($position === 1) {
                        for ($i = 0; $i < $slots; $i++) {
                            $slot = $this->tryLock($root . '/slot-' . $i . '.lock');
                            if (!$slot) continue;
                            // Readers only need this lock while making the local copy.
                            $db = $base === null ? null : $this->tryLock(
                                $base . '/.miz2prel.lock', $view ? LOCK_SH : LOCK_EX
                            );
                            if ($base === null || $db) {
                                fclose($ticket);
                                $ticket = null;
                                @unlink($root . '/' . $marker);
                                return [$slot, $db];
                            }
                            fclose($slot);
                            break;
                        }
                    }
                } finally {
                    fclose($gate);
                }
                if ($shown !== $position || hrtime(true) >= $pulse) {
                    if ($base !== null) $this->sendState('queued', $position);
                    $shown = $position;
                    $pulse = hrtime(true) + 3e9;
                }
                usleep(100000);
            }
            throw new RuntimeException('Queue wait limit reached', 429);
        } finally {
            if ($ticket) {
                fclose($ticket);
                @unlink($root . '/' . $marker);
            }
        }
    }

    private function checkTime(float $deadline): void
    {
        if (hrtime(true) >= $deadline) throw new RuntimeException('Verification time limit reached', 408);
        if (connection_aborted()) throw new RuntimeException('Connection closed');
    }

    // A verification sees a private copy of *local* vocabulary and exports.
    // The installed MML remains in MIZFILES and is never copied or changed.
    private function stageLibrary(string $base, string $work, ?string $article, float $deadline): void
    {
        foreach (['TEXT', 'dict', 'prel'] as $part) $this->ensureDirectory("$work/$part");
        foreach (['dict', 'prel'] as $part) {
            foreach (["$base/" . strtoupper($part), "$base/$part"] as $src) {
                if (!is_dir($src)) continue;
                foreach (new DirectoryIterator($src) as $file) {
                    if ($file->isDot() || !$file->isFile()) continue;
                    $name = strtolower($file->getFilename());
                    if (!preg_match('/^[a-z0-9_]+\.[a-z0-9_]+$/D', $name)) continue;
                    if ($part === 'dict' && substr($name, -4) !== '.voc') continue;
                    if ($part === 'prel' && $article !== null && $this->isExport($name, $article)) continue;
                    $this->checkTime($deadline);
                    if (!@copy($file->getPathname(), "$work/$part/$name")) {
                        throw new RuntimeException('Cannot copy local Mizar library');
                    }
                }
                if ($this->isWindows()) break; // case-insensitive directory aliases
            }
        }
    }

    private function isExport(string $name, string $article): bool
    {
        return pathinfo($name, PATHINFO_FILENAME) === $article &&
            preg_match('/\.(?:dcl|dco|def|dfr|did|dno|dpr|drd|dre|sch|the|axm)$/D', $name);
    }

    // Publish only this article, under the exclusive workspace lock. Stage
    // replacements on the destination volume and undo a partial installation.
    private function publish(string $base, string $work, string $article, float $deadline): void
    {
        $dest = $base . '/prel';
        $this->ensureDirectory($dest);
        $tag = $dest . '/.mvd-' . bin2hex(random_bytes(8)) . '-';
        $pending = $backup = $installed = [];
        try {
            foreach (new DirectoryIterator($work . '/prel') as $file) {
                $name = strtolower($file->getFilename());
                if (!$file->isFile() || !$this->isExport($name, $article)) continue;
                $this->checkTime($deadline);
                if (!$file->getSize()) throw new RuntimeException('Empty Mizar export');
                $pending[$name] = $tag . 'new-' . $name;
                if (!@copy($file->getPathname(), $pending[$name])) {
                    throw new RuntimeException('Cannot stage Mizar exports');
                }
            }
            // Some miz2prel wrappers return zero even if transfer failed.
            if (!$pending) throw new RuntimeException('No Mizar exports were produced');
            $this->checkTime($deadline);
            foreach (scandir($dest) as $name) {
                if (!$this->isExport(strtolower($name), $article) || !is_file("$dest/$name")) continue;
                $old = $tag . 'old-' . $name;
                if (!@rename("$dest/$name", $old)) throw new RuntimeException('Cannot back up local export');
                $backup[$name] = $old;
            }
            foreach ($pending as $name => $src) {
                if (!@rename($src, "$dest/$name")) throw new RuntimeException('Cannot install local export');
                $installed[] = "$dest/$name";
            }
        } catch (Throwable $e) {
            foreach ($installed as $path) @unlink($path);
            foreach ($backup as $name => $old) @rename($old, "$dest/$name");
            throw $e;
        } finally {
            foreach ($pending as $path) @unlink($path);
        }
        foreach ($backup as $old) @unlink($old);
    }

    private function removeWorkspace(string $dir): void
    {
        foreach (@scandir($dir) ?: [] as $name) {
            if ($name === '.' || $name === '..') continue;
            $path = $dir . '/' . $name;
            if (is_link($path) || !is_dir($path)) @unlink($path);
            else $this->removeWorkspace($path);
        }
        @rmdir($dir);
    }

    private function verifyJob(array $job, array &$result, int $wait, int $runtime): bool
    {
        $base = $job['work'];
        $root = $this->jobRoot();
        $this->ensureDirectory($base);
        $view = $job['kind'] === 'view';
        $article = $view ? null : strtolower(substr($job['filename'], 0, -4));
        $name = $view ? 'tmp' . bin2hex(random_bytes(10)) . '.miz' : $article . '.miz';
        $work = $root . '/j' . bin2hex(random_bytes(10));
        [$slot, $db] = $this->reserve($root, $base, $view, $wait);
        $created = false;
        // Measure work on the server after queue admission, excluding cleanup.
        $started = hrtime(true);
        try {
            $deadline = $started + $runtime * 1e9;
            $this->sendState('running');
            if (!@mkdir($work, 0700)) throw new RuntimeException('Cannot create private workspace');
            $created = true;
            $this->stageLibrary($base, $work, $article, $deadline);
            if ($view) { fclose($db); $db = null; }
            $relative = 'TEXT' . DIRECTORY_SEPARATOR . $name;
            $path = $work . DIRECTORY_SEPARATOR . $relative;
            if (@file_put_contents($path, $job['content']) !== strlen($job['content'])) {
                throw new RuntimeException('Cannot write Mizar article');
            }
            $paths = $this->resolvePaths();
            putenv('MIZFILES=' . $paths['share']);
            $result['versions'] = $this->installedVersions($paths['share']);
            $tools = ['makeenv', 'verifier'];
            if (!$view) $tools[] = 'miz2prel';
            foreach ($tools as $tool) {
                $args = $tool === 'verifier' ? ['-q', '-l', $relative] : [$relative];
                if (!$this->runTool($paths, $work, $tool, $args, $path, $result['versions'], $deadline)) return false;
            }
            if (!$view) $this->publish($base, $work, $article, $deadline);
            return true;
        } finally {
            $result['elapsedMs'] = round((hrtime(true) - $started) / 1e6, 2);
            if ($db) fclose($db);
            if ($created) $this->removeWorkspace($work);
            fclose($slot);
        }
    }

    private function runTool($paths, $work, $tool, $args, $path, array &$versions, float $deadline): bool
    {
        $exe = $this->findExe($paths['exe'], $tool);
        if (!$exe) throw new RuntimeException("$tool not found");
        // Replace only the suffix. The parent directory can be named .mizar-work.
        $err = substr($path, 0, -4) . '.err';
        clearstatcache(true, $err);
        if (is_file($err) && !@unlink($err)) {
            throw new RuntimeException('Cannot reset diagnostic file');
        }
        $status = $this->executeTool($exe, $tool, $args, $work, $versions, $deadline);
        clearstatcache(true, $err);
        if ($this->handleCompilationErrors($err, $paths['share'] . DIRECTORY_SEPARATOR . 'mizar.msg')) {
            return false;
        }
        if ($status !== 0) throw new RuntimeException("$tool exited with status $status");
        if ($tool === 'verifier' && !is_file($err)) {
            throw new RuntimeException('Missing verifier diagnostic file');
        }
        return true;
    }

    /* ===================== Errors ===================== */

    private function getMizarErrorMessages($mizarMsgFile)
    {
        if (!is_file($mizarMsgFile)) return [];
        $errorMessages = [];
        $lines = file($mizarMsgFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        $isReading = false; $key = 0;
        foreach ($lines as $line) {
            if (preg_match('/# (\d+)/', $line, $m)) { $isReading = true; $key = (int)$m[1]; }
            elseif ($isReading) { $errorMessages[$key] = $line; $isReading = false; }
        }
        return $errorMessages;
    }

    private function handleCompilationErrors($errFilename, $mizarMsgFilePath)
    {
        if (!file_exists($errFilename)) return false;
        $lines = @file($errFilename, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) throw new RuntimeException('Cannot read diagnostic file');
        if (!$lines) return false;
        $messages = $this->getMizarErrorMessages($mizarMsgFilePath);
        $errs = [];
        foreach ($lines as $ln) {
            if (preg_match('/(\d+)\s+(\d+)\s+(\d+)/', $ln, $m)) {
                $code = (int)$m[3];
                $errs[] = [
                    'code'    => $code,
                    'line'    => (int)$m[1],
                    'column'  => (int)$m[2],
                    'message' => $messages[$code] ?? 'Unknown error'
                ];
            }
        }
        if ($errs) {
            echo "event: compileErrors\n";
            echo "data: " . json_encode($errs, JSON_INVALID_UTF8_SUBSTITUTE) . "\n\n";
            @ob_flush(); @flush();
            return true;
        }
        throw new RuntimeException('Unrecognized Mizar diagnostics');
    }

    private function sendAjaxResponse($success, $message, $data = '')
    {
        header('Content-Type: application/json');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        header('Pragma: no-cache');
        header('Expires: 0');
        echo json_encode(['success' => $success, 'message' => $message, 'data' => $data]);
        exit;
    }

    // Export the reader's editor snapshot with vocabulary from the displayed revision.
    // Neither the shared DICT directory nor the verifier's work files are included.
    private function downloadArticleZip()
    {
        global $INPUT;
        $page = cleanID($INPUT->post->str('id'));
        if (!checkSecurityToken()) {
            http_response_code(403);
            $this->sendAjaxResponse(false, 'Page read permission required');
        }
        $text = $this->displayedPageText($page);
        $article = $this->extractMizarContent($text);
        if (!$article || isset($article['error'])) {
            http_response_code(400);
            $this->sendAjaxResponse(false, $article['error'] ?? 'Mizar content not found');
        }
        $content = $INPUT->post->str('content');
        if (trim($content) === '') {
            http_response_code(400);
            $this->sendAjaxResponse(false, 'Empty Mizar article');
        }
        try {
            $vocabs = $this->pageVocabularies($text);
        } catch (RuntimeException $e) {
            http_response_code(400);
            $this->sendAjaxResponse(false, $e->getMessage());
        }

        // DokuWiki's in-memory writer also works without PHP's ext-zip.
        $stem = substr($article['fileName'], 0, -4);
        try {
            $zip = new Zip();
            $zip->create();
            $zip->setCompression(function_exists('gzcompress') ? 1 : 0);
            $zip->addData($stem . '.miz', $content);
            foreach ($vocabs as $name => $body) $zip->addData($name . '.voc', $body);
            $bytes = $zip->getArchive();
        } catch (Throwable $e) {
            http_response_code(500);
            $this->sendAjaxResponse(false, 'Cannot create ZIP file');
        }
        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="' . $stem . '.zip"');
        header('Cache-Control: private, no-store');
        header('X-Content-Type-Options: nosniff');
        echo $bytes;
        exit;
    }

    private function handle_create_combined_file()
    {
        global $INPUT;
        $combinedContent = $INPUT->post->str('content');
        $filename = $INPUT->post->str('filename', 'combined_file.miz');

        if (!empty($combinedContent)) {
            $this->sendAjaxResponse(true, 'File created successfully', [
                'filename' => $filename,
                'content'  => $combinedContent
            ]);
        } else {
            $this->sendAjaxResponse(false, 'Content is empty, no file created');
        }
    }
}

