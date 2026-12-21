import { Viewport } from './viewport.js';
import { checkFile, readModel } from './model.js';

const $ = id => document.getElementById(id);
const host = window.chrome.webview;
const guide = $('guide');
const busy = $('busy');
let view;

function fileSize(bytes) {
  if (bytes < 1024) return bytes + ' bytes';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

function setLoading(name) {
  $('problem').hidden = $('empty').hidden = true;
  $('progress').textContent = 'Opening ' + name + '…';
  busy.hidden = false;
  $('open').disabled = true;
  showMenu(false);
  guide.close();
}

function finishLoading() {
  busy.hidden = true;
  $('open').disabled = false;
  $('empty').hidden = !!view?.asset;
}

function showError(reason) {
  finishLoading();
  $('reason').textContent = reason;
  $('problem').hidden = false;
}

async function showFile(name, getBytes, sample = false) {
  setLoading(name);
  try {
    const bytes = await getBytes();
    checkFile(name, bytes.byteLength);
    // Let the busy indicator paint before decoding the scene.
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const asset = await readModel(bytes);
    if (!view) {
      try {
        view = new Viewport($('viewport'), $('axes'));
      } catch {
        throw new Error('3D graphics unavailable. Check your graphics driver and WebView2 installation.');
      }
      view.controls.addEventListener('start', () => setSpin(false));
      $('axes').addEventListener('click', () => setSpin(false));
    }
    view.show(asset);
    document.body.classList.remove('welcome');
    document.title = name + ' — USDZ Viewer';
    $('filename').textContent = $('filename').title = name;
    $('sample').hidden = !sample;
    $('metadata').textContent = fileSize(bytes.byteLength) + '  ·  ' +
      asset.triangles.toLocaleString() + (asset.triangles === 1 ? ' triangle' : ' triangles');
    $('controls').hidden = false;
    $('animate').hidden = !asset.clip;
    setPlaying(false);
    setSpin(false);
    finishLoading();
  } catch (error) {
    showError(error.message);
  }
}

function showSample() {
  if (!busy.hidden) return;
  return showFile('Studio Camera.usdz', async () => {
    const response = await fetch('sample.usdz');
    if (!response.ok) throw new Error('The sample model is unavailable.');
    return response.arrayBuffer();
  }, true);
}

function showMenu(visible) {
  $('modes').hidden = !visible;
  $('mode').setAttribute('aria-expanded', visible);
}

function setSpin(enabled) {
  view.controls.autoRotate = enabled;
  $('spin').setAttribute('aria-pressed', enabled);
  view.invalidate();
}

function setPlaying(playing) {
  view.playing = playing;
  $('animate').setAttribute('aria-pressed', playing);
  $('animate').title = playing ? 'Pause animation' : 'Play animation';
  $('animate').setAttribute('aria-label', $('animate').title);
  $('animate').querySelector('use').setAttribute('href', playing ? '#pause' : '#play');
  // The shadow is baked at the origin and cannot follow an animated model.
  if (playing) view.shadow.visible = false;
  view.invalidate();
}

function setFullscreen(enabled) {
  const button = $('fullscreen');
  button.setAttribute('aria-pressed', enabled);
  button.title = enabled ? 'Exit full screen (Esc)' : 'Full screen (F11)';
  button.setAttribute('aria-label', button.title);
  button.querySelector('use').setAttribute('href', enabled ? '#shrink' : '#expand');
}

host.addEventListener('message', ({ data }) => {
  if (data === 'empty') finishLoading();
  else if (data === 'fullscreen' || data === 'windowed') setFullscreen(data === 'fullscreen');
  else if (data.loading) setLoading(data.loading);
  else if (data.error) showError(data.error);
});
host.addEventListener('sharedbufferreceived', async event => {
  const bytes = event.getBuffer();
  try {
    await showFile(event.additionalData.name, () => bytes);
  } finally {
    host.releaseBuffer(bytes);
  }
});

$('browse').onclick = $('open').onclick = () => host.postMessage('open');
$('dismiss').onclick = () => { $('problem').hidden = true; };
$('help').onclick = () => guide.showModal();
$('done').onclick = () => guide.close();
$('licenses').onclick = async () => {
  const dialog = $('notices');
  dialog.querySelector('pre').textContent = await (await fetch('notices.txt')).text();
  dialog.showModal();
};
$('close-notices').onclick = () => $('notices').close();
for (const dialog of [guide, $('notices')]) {
  dialog.onclick = event => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  };
}
document.querySelectorAll('.sample-button').forEach(button => { button.onclick = showSample; });
$('fit').onclick = () => { setSpin(false); view.fit(); };
$('grid').onclick = () => {
  view.grid.visible = !view.grid.visible;
  $('grid').setAttribute('aria-pressed', view.grid.visible);
  view.invalidate();
};
$('spin').onclick = () => setSpin(!view.controls.autoRotate);
$('animate').onclick = () => setPlaying(!view.playing);
$('fullscreen').onclick = () => host.postMessage('fullscreen');
$('mode').onclick = () => {
  showMenu($('modes').hidden);
  if (!$('modes').hidden) $('modes').querySelector('[aria-pressed=true]').focus();
};
for (const option of $('modes').children) {
  option.onclick = () => {
    view.changeMode(option.dataset.mode);
    $('mode-name').textContent = option.textContent;
    $('mode').firstElementChild.className = 'sphere ' + option.dataset.mode;
    for (const button of $('modes').children) button.setAttribute('aria-pressed', option === button);
    showMenu(false);
    $('mode').focus();
  };
}
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.selector')) showMenu(false);
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('.selector')) showMenu(false);
});

window.addEventListener('keydown', event => {
  if (guide.open || event.altKey || event.repeat) return;
  const key = event.key.toLowerCase();
  if (event.ctrlKey) {
    if (key === 'o') {
      event.preventDefault();
      $('open').click();
    }
    return;
  }
  if (key === 'escape') {
    if (!$('modes').hidden) {
      showMenu(false);
      $('mode').focus();
    } else if (!$('problem').hidden) $('dismiss').click();
    else if ($('fullscreen').getAttribute('aria-pressed') === 'true') $('fullscreen').click();
    return;
  }
  if (key === '?' || key === 'f1') {
    event.preventDefault();
    $('help').click();
    return;
  }
  if (!view?.asset) return;
  const action = new Map([['f', 'fit'], ['g', 'grid'], ['r', 'spin'], ['f11', 'fullscreen']]).get(key);
  if (action) {
    event.preventDefault();
    $(action).click();
  }
});

window.addEventListener('dragover', event => {
  event.preventDefault();
  if (!busy.hidden || !event.dataTransfer.types.includes('Files')) return;
  event.dataTransfer.dropEffect = 'copy';
  $('drop').hidden = false;
});
window.addEventListener('dragleave', event => {
  if (!event.relatedTarget) $('drop').hidden = true;
});
window.addEventListener('drop', event => {
  event.preventDefault();
  $('drop').hidden = true;
  if (!busy.hidden) return;
  guide.close();
  const files = event.dataTransfer.files;
  if (files.length !== 1) return showError('Drop one USDZ file at a time.');
  const file = files[0];
  showFile(file.name, () => {
    checkFile(file.name, file.size);
    return file.arrayBuffer();
  });
});

host.postMessage('ready');
