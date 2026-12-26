import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { File, Directory, Paths } from 'expo-file-system';
import { resolveMediaUrl } from '../utils/listing';
import { registerWatermarkProcessor } from '../utils/shopPhotoWatermark';

const HTML = `<!DOCTYPE html><html><body><script>
function load(src) {
  return new Promise(function (resolve, reject) {
    var img = new Image();
    img.onload = function () { resolve(img); };
    img.onerror = reject;
    img.src = src;
  });
}
function place(position, width, height, markW, markH, pad) {
  var right = String(position || '').indexOf('right') >= 0;
  var bottom = String(position || 'bottom-left').indexOf('bottom') === 0;
  return {
    x: right ? width - markW - pad : pad,
    y: bottom ? height - markH - pad : pad
  };
}
async function run(job) {
  try {
    var photo = await load(job.photo);
    var canvas = document.createElement('canvas');
    canvas.width = photo.width;
    canvas.height = photo.height;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(photo, 0, 0);
    var pad = Math.round(Math.min(photo.width, photo.height) * 0.03);
    var sizes = { small: 0.16, medium: 0.24, large: 0.32 };
    var markW = Math.round(photo.width * (sizes[job.size] || 0.16));
    var drew = false;
    if (job.logo) {
      try {
        var logo = await load(job.logo);
        var markH = Math.max(1, Math.round(markW * (logo.height / Math.max(1, logo.width))));
        var pos = place(job.position, photo.width, photo.height, markW, markH, pad);
        ctx.globalAlpha = 0.86;
        ctx.drawImage(logo, pos.x, pos.y, markW, markH);
        ctx.globalAlpha = 1;
        drew = true;
      } catch (e) {}
    }
    if (!drew && job.shopName) {
      var fontSize = Math.max(18, Math.round(markW * 0.22));
      ctx.font = '700 ' + fontSize + 'px sans-serif';
      var text = String(job.shopName).slice(0, 22);
      var textW = Math.ceil(ctx.measureText(text).width);
      var textH = Math.round(fontSize * 1.4);
      var textPos = place(job.position, photo.width, photo.height, textW, textH, pad);
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, textPos.x, textPos.y + fontSize);
      ctx.globalAlpha = 1;
    }
    var data = canvas.toDataURL('image/jpeg', 0.9);
    window.ReactNativeWebView.postMessage(JSON.stringify({ id: job.id, data: data }));
  } catch (error) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ id: job.id, error: String(error && error.message || error) }));
  }
}
</script></body></html>`;

function mimeFor(uri) {
  const lower = String(uri || '').toLowerCase();
  if (lower.includes('.png')) return 'image/png';
  if (lower.includes('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function localFileUri(uri) {
  const resolved = resolveMediaUrl(uri) || uri;
  if (!resolved) return '';
  if (resolved.startsWith('file:') || resolved.startsWith('content:')) return resolved;
  if (!/^https?:\/\//i.test(resolved)) return resolved;
  const folder = new Directory(Paths.cache, 'shop-watermarks');
  if (!folder.exists) folder.create();
  const downloaded = await File.downloadFileAsync(resolved, folder);
  return downloaded.uri;
}

async function dataUrlFor(uri) {
  const local = await localFileUri(uri);
  if (!local) return '';
  const file = new File(local);
  const base64 = await file.base64();
  return `data:${mimeFor(local)};base64,${base64}`;
}

function writeJpeg(dataUrl) {
  const raw = String(dataUrl || '').replace(/^data:image\/\w+;base64,/, '');
  if (!raw) throw new Error('empty watermark');
  const folder = new Directory(Paths.cache, 'shop-watermarks');
  if (!folder.exists) folder.create();
  const file = new File(folder, `wm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`);
  file.create();
  file.write(raw, { encoding: 'base64' });
  return file.uri;
}

/** Hidden canvas host. Store draft photos are drawn here, off the visible UI. */
export default function ShopWatermarkCanvas() {
  const webRef = useRef(null);
  const readyRef = useRef(false);
  const queueRef = useRef([]);
  const jobsRef = useRef(new Map());
  const seqRef = useRef(0);

  const flush = () => {
    if (!readyRef.current || !webRef.current) return;
    const next = queueRef.current.shift();
    if (!next) return;
    webRef.current.injectJavaScript(`run(${JSON.stringify(next.payload)}); true;`);
  };

  useEffect(() => {
    const process = async ({ uri, logoUri, shopName, settings }) => {
      const photo = await dataUrlFor(uri);
      let logo = '';
      if (logoUri) {
        try {
          logo = await dataUrlFor(logoUri);
        } catch {
          logo = '';
        }
      }
      const id = `wm-${Date.now()}-${seqRef.current++}`;
      const data = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          jobsRef.current.delete(id);
          reject(new Error('watermark timeout'));
        }, 12000);
        jobsRef.current.set(id, { resolve, reject, timer });
        queueRef.current.push({
          payload: {
            id,
            photo,
            logo,
            shopName: shopName || '',
            position: settings.position,
            size: settings.size,
          },
        });
        flush();
      });
      return writeJpeg(data);
    };
    return registerWatermarkProcessor(process);
  }, []);

  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: HTML }}
        javaScriptEnabled
        onLoadEnd={() => {
          readyRef.current = true;
          flush();
        }}
        onMessage={(event) => {
          let message = null;
          try {
            message = JSON.parse(event.nativeEvent.data);
          } catch {
            return;
          }
          const job = jobsRef.current.get(message?.id);
          if (!job) return;
          jobsRef.current.delete(message.id);
          clearTimeout(job.timer);
          if (message.error || !message.data) job.reject(new Error(message.error || 'watermark failed'));
          else job.resolve(message.data);
          flush();
        }}
      />
    </View>
  );
}
