<?php
// Link previews for /listing/:id. .htaccess sends only chat/social crawlers here;
// people still get the React app from index.html.

$api = getenv('KINBECH_API_URL') ?: 'https://kinbechapi.codersalpha.com';
$id = isset($_GET['id']) ? $_GET['id'] : '';

function serve_spa() {
  header('Content-Type: text/html; charset=utf-8');
  readfile(__DIR__ . '/index.html');
  exit;
}

if (!preg_match('/^[a-f0-9]{24}$/i', $id)) {
  serve_spa();
}

$url = $api . '/share/listing/' . $id;
$ua = 'kinbech-og-proxy (' . (isset($_SERVER['HTTP_USER_AGENT']) ? substr($_SERVER['HTTP_USER_AGENT'], 0, 200) : '') . ')';
$html = false;
$status = 0;

if (function_exists('curl_init')) {
  $ch = curl_init($url);
  curl_setopt_array($ch, array(
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 3,
    CURLOPT_TIMEOUT => 5,
    CURLOPT_USERAGENT => $ua,
  ));
  $html = curl_exec($ch);
  $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
  curl_close($ch);
} else {
  $ctx = stream_context_create(array('http' => array(
    'timeout' => 5,
    'follow_location' => 0,
    'ignore_errors' => true,
    'header' => 'User-Agent: ' . $ua . "\r\n",
  )));
  $html = @file_get_contents($url, false, $ctx);
  $headers = function_exists('http_get_last_response_headers') ? http_get_last_response_headers() : (isset($http_response_header) ? $http_response_header : array());
  if (isset($headers[0]) && preg_match('/\s(\d{3})\s/', $headers[0], $m)) {
    $status = (int) $m[1];
  }
}

if ($html === false || $status < 200 || $status >= 500 || stripos($html, 'og:title') === false) {
  serve_spa();
}

http_response_code($status === 404 ? 404 : 200);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300');
echo $html;
