import './config.js';
import { GA_EVENT_CATEGORIES, initAnalytics, sendGAEvent } from './analytics.js';
import { MODE, DEFAULT_MODE } from './config/modes.js';
import { insertLogo } from './ui/logos.js';
import { initializeTheme } from './ui/theme.js';
import { animateStudioLink } from './ui/studio-navigation.js';

initializeTheme();
initAnalytics();

const stream = id => `https://customer-tx4sic63nzl9h8jm.cloudflarestream.com/${id}/manifest/video.m3u8`;
const path = '/assets/workflows/';
const demos = {
    trace: {
        title: 'Party in miniature',
        source: [path + 'trace-source.jpg', path + 'trace-source.mp4', 'Friends dancing in the original footage'],
        result: [path + 'trace-result.jpg', path + 'trace-result.mp4', 'The same dance reimagined as miniature figures'],
        description: 'Refine or stylize the footage while staying close to the original shot.',
    },
    evolve: {
        title: 'Dance study',
        source: [path + 'evolve-source.jpg', path + 'evolve-source.mp4', 'A dancer in the source footage'],
        result: [path + 'evolve-result.jpg', path + 'evolve-result.mp4', 'The dancer reimagined as a drawing'],
        description: 'Reimagine the look of your clip while using its movement and composition as a guide.',
    },
    forge: {
        title: 'Zero gravity',
        source: [path + 'forge-source.jpg', path + 'forge-source.mp4', 'Performer on a green-screen set'],
        result: [path + 'forge-result.jpg', path + 'forge-result.mp4', 'An astronaut above Earth'],
        description: 'Build a new shot from a prompt, reference, or performance.',
    },
};
const list = document.querySelector('#workflows');
const still = document.querySelector('#screen-still');
const video = document.querySelector('#screen-video');
const screenFrame = document.querySelector('.screen-frame');
const timeline = document.querySelector('#screen-timeline');
const play = document.querySelector('#screen-play');
const screenStatus = document.querySelector('#screen-status');
const screenVersion = document.querySelector('#screen-version');
const versionButtons = [...document.querySelectorAll('[data-version]')];
const versions = document.querySelector('.version-buttons');
const open = document.querySelector('#open-workflow');
const dialog = document.querySelector('#preview');
const tutorial = document.querySelector('#preview-video');
const tutorialStatus = document.querySelector('#preview-status');
const builtIn = new Set([...list.children].map(button => button.dataset.workflow));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const revealTime = 1.5;
let playTransformation = false;
let allowAutoplay = true;
let workflow;
let version = 'result';
let revision = 0;
let tutorialRevision = 0;
let loader;
const players = new Map();

for (const [key, mode] of Object.entries(MODE)) {
    if (builtIn.has(key)) {
        insertLogo(key, list.querySelector(`[data-workflow="${key}"] .mode-mark`));
        continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.workflow = key;
    button.textContent = mode.title;
    list.append(button);
}

function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    loader ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
        script.addEventListener('load', () => resolve(window.Hls), { once: true });
        script.addEventListener('error', () => {
            script.remove();
            reject(new Error('Could not load the video player'));
        }, { once: true });
        document.head.append(script);
    }).catch(error => {
        loader = undefined;
        throw error;
    });
    return loader;
}

function release(media) {
    players.get(media)?.destroy();
    players.delete(media);
    media.pause();
    media.removeAttribute('src');
    media.preload = 'none';
    media.load();
}

async function attach(media, url, valid, onError) {
    if (!url.endsWith('.m3u8') || media.canPlayType('application/vnd.apple.mpegurl')) {
        media.src = url;
        return true;
    }
    const Hls = await loadHls();
    if (!valid()) return false;
    if (!Hls?.isSupported()) throw new Error('Stream playback unavailable');
    const player = new Hls();
    player.on(Hls.Events.ERROR, (_, data) => { if (valid() && data.fatal) onError(); });
    player.loadSource(url);
    player.attachMedia(media);
    players.set(media, player);
    return true;
}

function updatePlayButton() {
    const paused = video.paused;
    play.textContent = video.ended ? '↻' : paused ? '▶' : 'Ⅱ';
    play.setAttribute('aria-label', video.ended ? 'Replay transformation' : paused ? 'Play example' : 'Pause example');
}

function updateTimeline(time = video.currentTime) {
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    timeline.style.setProperty('--playhead', Math.min(time / duration, 1));
    timeline.style.setProperty('--cut', playTransformation ? Math.min(revealTime / duration, 1) * 100 + '%' : '100%');
    timeline.hidden = false;
}

function showUnavailable() {
    if (video.hidden) return;
    video.hidden = true;
    release(video);
    timeline.hidden = true;
    screenStatus.textContent = 'This example is unavailable. You can still open the workflow.';
    screenStatus.hidden = false;
    updatePlayButton();
}

async function playExample(time = 0, autoplay = true) {
    const media = demos[workflow]?.[version];
    if (!media) return;
    const stamp = ++revision;
    const valid = () => revision === stamp;
    screenStatus.hidden = true;
    video.hidden = false;
    video.preload = autoplay ? 'metadata' : 'auto';
    video.poster = media[0];
    try {
        if (!await attach(video, media[1], valid, showUnavailable) || !valid()) return;
        if (time > 0) {
            const seek = () => {
                if (!valid()) return;
                if (Number.isFinite(video.duration)) video.currentTime = Math.min(time, Math.max(0, video.duration - .05));
                if (autoplay) video.play().catch(error => handlePlaybackError(error, valid));
            };
            if (video.readyState) seek();
            else video.addEventListener('loadedmetadata', seek, { once: true });
        } else if (autoplay) {
            await video.play();
        }
    } catch (error) {
        handlePlaybackError(error, valid);
    }
}

function handlePlaybackError(error, valid) {
    if (!valid() || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') {
        playTransformation = false;
        updatePlayButton();
        return;
    }
    showUnavailable();
}

function showVersion(selected, keepPlayback = false, previousTime = video.currentTime) {
    revision++;
    video.hidden = true;
    release(video);
    screenStatus.hidden = true;
    version = selected;
    const media = demos[workflow]?.[selected];
    screenVersion.textContent = media ? (selected === 'source' ? 'Source' : 'Result') : 'Workflow';
    screenVersion.dataset.version = media ? selected : '';
    still.hidden = !media;
    if (media) {
        still.src = media[0];
        still.alt = media[2] || `${MODE[workflow].title} example frame`;
        still.classList.remove('reveal-frame');
        requestAnimationFrame(() => still.classList.add('reveal-frame'));
    }
    play.hidden = !media;
    versions.hidden = !demos[workflow]?.source;
    for (const button of versionButtons) button.setAttribute('aria-pressed', String(button.dataset.version === selected));
    updatePlayButton();
    if (keepPlayback || (selected && previousTime > 0 && media)) playExample(previousTime, keepPlayback);
    else if (!media) {
        screenStatus.textContent = 'Open this workflow to use it with your footage.';
        screenStatus.hidden = false;
    }
}

function choose(key) {
    const mode = MODE[key];
    if (!mode || key === workflow) return;
    workflow = key;
    timeline.hidden = true;
    timeline.style.removeProperty('--playhead');
    document.body.dataset.workflow = key;
    screenFrame.dataset.media = key;
    for (const button of list.children) button.setAttribute('aria-pressed', String(key === button.dataset.workflow));
    document.querySelector('#workflow-description').textContent = demos[key]?.description || mode.description;
    const options = document.querySelector('#workflow-options');
    options.textContent = Object.values(mode.subModes || {}).map(item => item.title).join(' · ');
    options.hidden = !options.textContent;
    document.querySelector('#screen-workflow').textContent = mode.title;
    document.querySelector('#screen-clip').textContent = demos[key]?.title || mode.title;
    open.href = `/dashboard.html?mode=${encodeURIComponent(key)}`;
    open.firstChild.textContent = `Open ${mode.title} `;
    playTransformation = Boolean(demos[key]?.source && allowAutoplay
        && !reducedMotion.matches && !navigator.connection?.saveData && !document.hidden);
    showVersion(playTransformation ? 'source' : 'result', playTransformation, 0);
}

list.addEventListener('click', event => {
    const button = event.target.closest('[data-workflow]');
    if (button) choose(button.dataset.workflow);
});
list.addEventListener('keydown', event => {
    const current = [...list.children].indexOf(event.target);
    const offset = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (current < 0 || !offset) return;
    event.preventDefault();
    const next = list.children[(current + offset + list.children.length) % list.children.length];
    next.focus();
    choose(next.dataset.workflow);
});
for (const button of versionButtons) button.addEventListener('click', () => {
    playTransformation = false;
    if (version !== button.dataset.version) showVersion(button.dataset.version, !video.paused);
});
play.addEventListener('click', () => {
    if (!video.paused) {
        allowAutoplay = false;
        video.pause();
    } else if (!video.hidden) {
        if (video.ended) {
            playTransformation = true;
            showVersion('source', true, 0);
        } else {
            const stamp = revision;
            video.play().catch(error => handlePlaybackError(error, () => stamp === revision));
        }
    } else {
        playExample();
    }
});
for (const type of ['play', 'pause', 'ended']) video.addEventListener(type, updatePlayButton);
video.addEventListener('error', showUnavailable);
video.addEventListener('loadedmetadata', () => updateTimeline());
video.addEventListener('timeupdate', () => {
    updateTimeline();
    if (!playTransformation || version !== 'source' || video.paused || video.currentTime < revealTime) return;
    showVersion('result', true);
});
video.addEventListener('ended', () => {
    if (playTransformation && !document.hidden) showVersion('source', true, 0);
});
function pauseAutomaticPreview() {
    playTransformation = false;
    video.pause();
}
document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseAutomaticPreview();
});
reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) pauseAutomaticPreview();
});
window.addEventListener('pagehide', () => {
    revision++;
    tutorialRevision++;
    video.pause();
    tutorial.pause();
});
open.addEventListener('click', () => sendGAEvent('menu_option_clicked', {
    event_category: GA_EVENT_CATEGORIES.NAVIGATION,
    event_label: 'Main Menu Navigation',
    selected_tool: workflow,
}));

function tutorialUnavailable() {
    if (!dialog.open) return;
    tutorialStatus.textContent = 'The tutorial video is unavailable.';
    tutorialStatus.hidden = false;
}

document.querySelector('#tutorial-trigger').addEventListener('click', async () => {
    const stamp = ++tutorialRevision;
    const valid = () => stamp === tutorialRevision && dialog.open;
    pauseAutomaticPreview();
    tutorialStatus.hidden = true;
    dialog.showModal();
    try {
        await attach(tutorial, stream('1307d85315aa1f6a81230613c1dc22c9'), valid, tutorialUnavailable);
    } catch {
        if (valid()) tutorialUnavailable();
    }
});
tutorial.addEventListener('error', tutorialUnavailable);
dialog.addEventListener('close', () => {
    tutorialRevision++;
    release(tutorial);
});
animateStudioLink(open, screenFrame.closest('.launch-screen'), pauseAutomaticPreview);
const requested = new URLSearchParams(location.search).get('workflow');
choose(Object.hasOwn(MODE, requested) ? requested : DEFAULT_MODE);
