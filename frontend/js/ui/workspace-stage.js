import { getCurrentModeName, MODE, DEFAULT_MODE } from '../config/modes.js';

import { animateStudioLink } from './studio-navigation.js';

const stage = document.querySelector('.workspace-stage');
const mode = getCurrentModeName();
const workflow = Object.hasOwn(MODE, mode) ? MODE[mode] : MODE[DEFAULT_MODE];
document.body.dataset.workflow = mode;
document.querySelector('#stage-workflow').textContent = workflow.title + ' viewfinder';
document.querySelector('#workflow-intent').textContent = workflow.description;
const back = document.querySelector('.back-arrow');
back.href = '/?workflow=' + encodeURIComponent(mode);
document.querySelector('#workflow-settings-context').textContent = `Fine-tune ${workflow.title}`;

const uploadArea = document.querySelector('#uploadArea');
const resultArea = document.querySelector('#resultArea');
const sourcePanel = uploadArea.closest('.workspace-monitor');
const resultPanel = resultArea.closest('.workspace-monitor');
const sourceName = document.querySelector('#source-filename');
const resultReady = document.querySelector('#result-ready');
const transport = document.querySelector('#play-both');
const layouts = [...stage.querySelectorAll('button[data-layout]')];
const sourceVideo = () => sourcePanel.querySelector('video');
const resultVideo = () => resultPanel.querySelector('video');
animateStudioLink(back, stage, () => {
    sourceVideo()?.pause();
    resultVideo()?.pause();
});
const mobile = matchMedia('(max-width: 600px)');
let linked = false;
let currentPair = [];
let playRevision = 0;
let loopingSource = false;

function endLinkedPlayback() {
    playRevision++;
    if (!linked) return;
    linked = false;
    if (currentPair[0]) currentPair[0].loop = loopingSource;
    currentPair.forEach(video => video.pause());
    transport.textContent = 'Play together';
    transport.setAttribute('aria-pressed', 'false');
}

function setLayout(layout) {
    if (layout !== 'both') endLinkedPlayback();
    if (layout === 'result') sourceVideo()?.pause();
    if (layout === 'source') resultVideo()?.pause();
    stage.dataset.layout = layout;
    sourcePanel.hidden = layout === 'result';
    resultPanel.hidden = layout === 'source';
    for (const button of layouts) button.setAttribute('aria-pressed', String(button.dataset.layout === layout));
    updateTransport();
}

function updateTransport() {
    const source = sourceVideo();
    const result = resultVideo();
    const filename = uploadArea.dataset.filename;
    sourceName.textContent = sourceName.title = filename || '';
    sourceName.hidden = !filename;
    stage.toggleAttribute('data-portrait', Boolean(source?.videoWidth && source.videoHeight > source.videoWidth));
    resultReady.hidden = !result || Boolean(result.error) || result.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
    if (currentPair[0] !== source || currentPair[1] !== result) {
        endLinkedPlayback();
        currentPair.forEach(video => {
            video?.removeEventListener('pause', endLinkedPlayback);
            video?.removeEventListener('ended', endLinkedPlayback);
        });
        currentPair = [source, result];
        currentPair.forEach(video => {
            video?.addEventListener('pause', endLinkedPlayback);
            video?.addEventListener('ended', endLinkedPlayback);
        });
    }
    transport.hidden = !(source?.readyState && result?.readyState && stage.dataset.layout === 'both');
}

async function playTogether() {
    if (linked) return endLinkedPlayback();
    const [source, result] = currentPair;
    if (!source?.readyState || !result?.readyState) return;
    const end = Math.min(source.duration, result.duration);
    if (!Number.isFinite(end) || end <= 0) return;
    const time = source.currentTime < end - .1 ? source.currentTime : 0;
    source.currentTime = result.currentTime = time;
    loopingSource = source.loop;
    source.loop = false;
    linked = true;
    const revision = ++playRevision;
    transport.textContent = 'Pause both';
    transport.setAttribute('aria-pressed', 'true');
    try {
        await Promise.all([source.play(), result.play()]);
        if (revision !== playRevision && !linked) [source, result].forEach(video => video.pause());
    } catch {
        if (revision === playRevision) endLinkedPlayback();
    }
}

for (const button of layouts) button.addEventListener('click', () => setLayout(button.dataset.layout));
transport.addEventListener('click', playTogether);
const monitorObserver = new MutationObserver(updateTransport);
for (const panel of [uploadArea, resultArea]) {
    monitorObserver.observe(panel, { childList: true, subtree: true });
    panel.addEventListener('loadedmetadata', updateTransport, true);
    panel.addEventListener('loadeddata', updateTransport, true);
    panel.addEventListener('error', updateTransport, true);
}
sourcePanel.addEventListener('timeupdate', () => {
    if (!linked) return;
    const [source, result] = currentPair;
    if (Math.abs(source.currentTime - result.currentTime) > .18 && !result.seeking &&
        source.currentTime < result.duration) result.currentTime = source.currentTime;
}, true);

const progress = resultArea.querySelector('.loading-bar');
function showProgressOnPhone() {
    if (mobile.matches && stage.dataset.layout === 'source' &&
        progress.classList.contains('progress--starting')) {
        setLayout('result');
    }
}
const progressObserver = new MutationObserver(showProgressOnPhone);
progressObserver.observe(progress, { attributes: true, attributeFilter: ['class'] });
document.addEventListener('visibilitychange', () => { if (document.hidden) endLinkedPlayback(); });
setLayout(mobile.matches ? 'source' : 'both');
