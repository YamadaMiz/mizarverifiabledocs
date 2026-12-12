<?php
// SPDX-License-Identifier: GPL-2.0-or-later
// SPDX-FileCopyrightText: 2024-2025 Yamada, M.
// DokuWiki Plugin Mizar Verifiable Docs (Action Component)

use dokuwiki\Extension\ActionPlugin;
use dokuwiki\Extension\EventHandler;
use dokuwiki\Extension\Event;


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
        if (!is_string($event->data)) return;

        $html = $event->data;
        if (strpos($html, 'mizarWrapper') !== false && strpos($html, 'id="hideAllButton"') === false) {
            $buttonHtml = '<div class="hideAllContainer">'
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

    /**
     * .exe は配列＋bypass_shell、.bat/.cmd は「cmd /C ""...""」の文字列＋shell経由で起動
     * @return array [$proc, $pipes] 失敗時は [null, []]
     */
    private function openProcess(string $exeOrBat, array $args, string $cwd): array
    {
        $des = [1 => ['pipe','w'], 2 => ['redirect',1]];

        if ($this->isWindows() && preg_match('/\.(bat|cmd)$/i', $exeOrBat)) {
            // cmd /C ""C:\path\tool.bat" "arg1" "arg2""
            $cmd = 'cmd.exe /C "'
                 . '"' . $exeOrBat . '"';
            foreach ($args as $a) {
                $cmd .= ' ' . escapeshellarg($a);
            }
            $cmd .= '"';
            $proc = proc_open($cmd, $des, $pipes, $cwd); // shell経由（bypass_shell=false）
        } else {
            $cmd = array_merge([$exeOrBat], $args);
            $proc = proc_open($cmd, $des, $pipes, $cwd, null, ['bypass_shell' => true]);
        }

        if (!is_resource($proc)) return [null, []];
        return [$proc, $pipes];
    }

    /* ===================== Source ===================== */

    // A page's vocabulary is saved by the ordinary DokuWiki page editor.
    // Keep custom articles and their generated preliminaries in a private workspace.
    private function vocabularyWork($page, $text)
    {
        $paths = $this->resolvePaths();
        if (!preg_match_all('~^<code text ([a-zA-Z0-9_]{1,8})\.voc>[ \t]*\r?\n(.*?)^</code>[ \t]*\r?$~ms', $text, $matches, PREG_SET_ORDER)) {
            return $paths['work'];
        }
        $vocabs = [];
        foreach ($matches as $match) {
            $name = strtolower($match[1]);
            if (isset($vocabs[$name]) || strlen($match[2]) > 65536 || strpos($match[2], "\0") !== false) {
                throw new RuntimeException('Invalid or duplicate vocabulary: ' . $name);
            }
            $vocabs[$name] = $match[2];
        }
        // Immutable vocabulary versions also keep concurrent revisions separate.
        ksort($vocabs);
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

    private function handleViewCompileRequest()
    {
        global $INPUT;
        $content = $INPUT->post->str('content');
        $page = cleanID($INPUT->post->str('id'));
        $work = $this->resolvePaths()['work'];
        if ($page !== '' && page_exists($page)) {
            if (auth_quickaclcheck($page) < AUTH_READ) {
                http_response_code(403); $this->sendAjaxResponse(false, 'Page read permission required');
            }
            try { $work = $this->vocabularyWork($page, rawWiki($page)); }
            catch (RuntimeException $e) { http_response_code(400); $this->sendAjaxResponse(false, $e->getMessage()); }
        }
        $this->queueJob('view', $work, $content);
    }

    // A one-use ticket ties each event stream to the exact submitted text.
    private function queueJob($kind, $work, $content, $filename = null)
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
        $this->sendAjaxResponse(true, 'Ready', ['ticket' => $ticket]);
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
        try {
            if (!$job || $job['kind'] !== $kind || $job['expires'] < time()) {
                throw new RuntimeException('Request expired. Please retry.');
            }
            $success = $this->verifyJob($job);
        } catch (RuntimeException $e) {
            echo "data: ERROR: " . $e->getMessage() . "\n\n";
        }
        echo "event: end\ndata: " . json_encode(['success' => $success]) . "\n\n";
        @ob_flush(); @flush();
    }

    /***** view_graph: SVG を返す *****/
    private function handleViewGraphRequest()
    {
        global $INPUT;
        $content = $INPUT->post->str('content', '');
        if ($content === '') { $this->sendAjaxResponse(false, 'Empty content'); return; }

        $tmp = tempnam(sys_get_temp_dir(), 'miz');
        $miz = $tmp . '.miz';
        rename($tmp, $miz);
        file_put_contents($miz, $content);

        $parser = __DIR__ . '/script/miz2svg.py';
        $py     = $this->getConf('py_cmd') ?: 'python';
        $svg    = shell_exec(escapeshellcmd($py) . ' ' . escapeshellarg($parser) . ' ' . escapeshellarg($miz));
        @unlink($miz);

        if ($svg) $this->sendAjaxResponse(true, 'success', ['svg' => $svg]);
        else      $this->sendAjaxResponse(false, 'conversion failed');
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

    private function verifyJob(array $job): bool
    {
        $work = $job['work'];
        $text = $work . DIRECTORY_SEPARATOR . 'TEXT';
        if (!is_dir($text) && !@mkdir($text, 0700, true) && !is_dir($text)) {
            throw new RuntimeException('Cannot create Mizar TEXT directory');
        }
        $view = $job['kind'] === 'view';
        $name = $view ? 'tmp' . bin2hex(random_bytes(10)) . '.miz' : $job['filename'];
        $path = $text . DIRECTORY_SEPARATOR . $name;
        $lock = null;
        if (!$view) {
            // miz2prel requires a stable article name and writes shared prel files.
            $lock = @fopen($work . DIRECTORY_SEPARATOR . '.miz2prel.lock', 'c');
            if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
                throw new RuntimeException('Cannot lock miz2prel workspace. Please retry.');
            }
        }
        try {
            if (@file_put_contents($path, $job['content']) !== strlen($job['content'])) {
                throw new RuntimeException('Cannot write Mizar article');
            }
            $paths = $this->resolvePaths();
            putenv('MIZFILES=' . $paths['share']);
            $relative = 'TEXT' . DIRECTORY_SEPARATOR . $name;
            $tools = ['makeenv', 'verifier'];
            if (!$view) $tools[] = 'miz2prel';
            foreach ($tools as $tool) {
                $args = $tool === 'verifier' ? ['-q', '-l', $relative] : [$relative];
                if (!$this->runTool($paths, $work, $tool, $args, $path)) return false;
            }
            return true;
        } finally {
            if ($view) {
                // Only remove files belonging to this randomly named request.
                $prefix = substr($name, 0, -3);
                foreach (new DirectoryIterator($text) as $entry) {
                    if (strpos($entry->getFilename(), $prefix) === 0 && $entry->isFile()) {
                        @unlink($entry->getPathname());
                    }
                }
            }
            if ($lock) fclose($lock);
        }
    }

    private function runTool($paths, $work, $tool, $args, $path): bool
    {
        $exe = $this->findExe($paths['exe'], $tool);
        if (!$exe) throw new RuntimeException("$tool not found");
        // Replace only the suffix. The parent directory can be named .mizar-work.
        $err = substr($path, 0, -4) . '.err';
        clearstatcache(true, $err);
        if (is_file($err) && !@unlink($err)) {
            throw new RuntimeException('Cannot reset diagnostic file');
        }
        [$proc, $pipes] = $this->openProcess($exe, $args, $work);
        if (!$proc) throw new RuntimeException("Cannot start $tool");
        while (($line = fgets($pipes[1])) !== false) {
            // Keep only the final progress update on a terminal line.
            $parts = explode("\r", rtrim($this->outUTF8($line), "\r\n"));
            $line = end($parts);
            echo "data: " . $line . "\n\n";
            @ob_flush(); @flush();
        }
        fclose($pipes[1]);
        $status = proc_close($proc);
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

