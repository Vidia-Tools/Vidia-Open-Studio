// =============================================================================
// Open Studio app boot (ST5)
// Slim, node-free boot: render data-driven controls + mode picker from
// controls/*.json + modes.json into the existing DOM mount points, seed the
// generation store, and wire upload + generate buttons. No graph, no NODE map,
// no per-feature module imports. Auth/session/theme/upload remain COPY-tier.
// =============================================================================

import { DEBUG_MODE } from '../config/index.js';
import { createLogger } from '../utils/logger.js';
import { initializeDebugIndicator } from '../ui/debug-indicator.js';
import { handleFileUpload } from '../ui/uploads.js';
import { initializeTheme } from '../ui/theme.js';
import { initializeProgressTracking } from '../ui/progress.js';
import { setupHelperText, toggleHint, updateNotification } from '../ui/helpers.js';
import { renderControls } from './controls-renderer.js';
import { handleGeneration } from '../features/generation/lifecycle.js';
import { initBuildMode } from '../build/build-mode.js';
import * as state from './state.js';
import { wsManager } from './websocket.js';
import * as store from './generation-store.js';
import { initializeFeatureWarnings } from '../ui/feature-warnings.js';

const logDebug = createLogger('App');

// Mount point ids the renderer injects into. If the index.html markup does not
// yet expose them (COPY-tier markup is being finalized in ST6), create a
// fallback container so controls still render and the data flow works.
const CONTROLS_MOUNT_ID = 'osControls';

function ensureMount(id) {
    let el = document.getElementById(id);
    if (el) return el;
    el = document.createElement('div');
    el.id = id;
    const host = document.querySelector('.dashboard') || document.querySelector('main') || document.body;
    host.appendChild(el);
    logDebug(`Created fallback mount #${id}`);
    return el;
}

export class VidiaApp {
    constructor() {
        this.elements = null;
        this.init();
    }

    async init() {
        try {
            this.initializeElements();

            // Render the mode picker + controls from manifests; the renderer
            // seeds the generation store with control defaults + the method.
            ensureMount(CONTROLS_MOUNT_ID);
            await renderControls({
                controlsContainerId: CONTROLS_MOUNT_ID,
            });

            this.initializePromptArea();
            this.setupEventBindings();
            this.initializeFeatures();
            const previousJob = wsManager.activeJob();
            if (previousJob) {
                state.setIsGenerating(true);
                state.setWorkflowCompleted(false);
                updateNotification('Reconnecting to your generation…', true, false, 0);
                wsManager.connect(previousJob);
            }

            logDebug('App initialized successfully');
        } catch (error) {
            console.error('Error during initialization:', error);
            import('../ui/helpers.js').then(module => {
                module.showErrorNotification(error.message);
            });
            if (this.elements && this.elements.helperText) {
                this.elements.helperText.innerHTML = error.message;
            }
        }
    }

    initializeElements() {
        this.elements = {
            uploadArea: document.getElementById('uploadArea'),
            fileUpload: document.getElementById('fileUpload'),
            resultArea: document.getElementById('resultArea'),
            previewButton: document.getElementById('previewButton'),
            fullGenerationButton: document.getElementById('fullGenerationButton'),
            estimatedCost: document.getElementById('estimatedCost'),
            helperText: document.getElementById('helperText'),
        };
        logDebug('DOM elements initialized');
    }

    /**
     * Wire prod's .prompt-area inputs into the generation store. Subject +
     * background build the combined prompt (prod combinedPrompt shape); style
     * and the auto-improve / replace-audio toggles ride along as params.
     * @returns {void}
     */
    initializePromptArea() {
        const subject = document.getElementById('mediumSubject');
        const background = document.getElementById('background');
        const style = document.getElementById('style');
        const autoImprove = document.getElementById('autoImproveToggle');
        const replaceAudio = document.getElementById('replaceAudioToggle');
        if (!subject) return;
        const sync = () => {
            const bg = background?.value?.trim();
            const prompt = bg ? `${subject.value}, ${bg} in the background` : subject.value;
            store.setParam('prompt', prompt);
            if (style?.value) store.setParam('style', style.value);
            store.setParam('auto_improve', !!autoImprove?.checked);
            // Prompt enhancement is a worker feature gate (manifest prompt_prep
            // stage, feature:"promptEnhance"); the prompt-area toggle drives it.
            store.setFeature('promptEnhance', !!autoImprove?.checked);
            // The single prompt-area sound toggle is method-aware (2026-07-12):
            // Envision generates its own foley inside generate_ltx via the
            // {sound} boolean, so the toggle drives that param and the MMAudio
            // audio stage (feature:"genAudio") stays off. All other methods
            // keep prod's behavior: the toggle drives genAudio.
            // Solo override (2026-07-14): Full Body Replacement in Solo mode
            // skips the generate stage, so the method-aware {sound} param never
            // fires and genAudio was force-disabled, producing no audio at all.
            // Route the toggle to genAudio (MMAudio) regardless of method.
            const soundOn = !!replaceAudio?.checked;
            const soloActive = !!store.getFeatures().fullBodyReplace
                && store.getParam('body_solo') === true;
            if (soloActive) {
                store.setParam('sound', false);
                store.setFeature('genAudio', soundOn);
            } else if (store.getMethod() === 'envision') {
                store.setParam('sound', soundOn);
                store.setFeature('genAudio', false);
            } else {
                store.setFeature('genAudio', soundOn);
            }
        };
        subject.addEventListener('input', sync);
        background?.addEventListener('input', sync);
        style?.addEventListener('change', sync);
        autoImprove?.addEventListener('change', sync);
        replaceAudio?.addEventListener('change', sync);
        // Re-route the sound toggle when the Forge submode (method) changes.
        document.getElementById('forgeModeSelect')?.addEventListener('change', sync);
        // Re-route when Solo or Full Body Replacement flips mid-session: the
        // Solo override rewires which audio target the toggle drives.
        document.getElementById('ctl_body_solo')?.addEventListener('change', sync);
        document.getElementById('ctl_fullBodyReplace')?.addEventListener('change', sync);
        sync();
        logDebug('Prompt area wired to generation store');
    }

    setupEventBindings() {
        const { uploadArea, fileUpload, previewButton, fullGenerationButton } = this.elements;

        // File upload (COPY-tier upload flow populates params.files.* on submit).
        if (uploadArea && fileUpload) {
            const sourcePicker = document.getElementById('sourcePicker');
            const replaceSource = document.getElementById('replaceSource');
            const sampleSource = document.getElementById('workspaceSample');
            const openPicker = () => fileUpload.click();
            (sourcePicker || uploadArea).addEventListener('click', openPicker);
            replaceSource?.addEventListener('click', openPicker);
            sampleSource?.addEventListener('click', async () => {
                const status = document.getElementById('sample-status');
                sampleSource.disabled = true;
                status.textContent = 'Loading example…';
                try {
                    const workflow = document.body.dataset.workflow;
                    const examples = {
                        trace: 'trace-source.mp4',
                        evolve: 'evolve-source.mp4',
                        forge: 'forge-source.mp4',
                    };
                    const name = Object.hasOwn(examples, workflow) ? examples[workflow] : examples.evolve;
                    const response = await fetch('/assets/workflows/' + name);
                    if (!response.ok) throw new Error();
                    const blob = await response.blob();
                    if (uploadArea.hasAttribute('data-filename') || uploadArea.hasAttribute('aria-busy')) return;
                    const files = new DataTransfer();
                    files.items.add(new File([blob], name, { type: 'video/mp4' }));
                    fileUpload.files = files.files;
                    fileUpload.dispatchEvent(new Event('change'));
                    status.textContent = '';
                } catch {
                    status.textContent = 'The example could not load. Choose a video to continue.';
                } finally {
                    sampleSource.disabled = false;
                }
            });
            fileUpload.addEventListener('change', async (event) => {
                const trigger = document.activeElement;
                uploadArea.setAttribute('aria-busy', 'true');
                if (sourcePicker) sourcePicker.disabled = true;
                if (replaceSource) replaceSource.disabled = true;
                try {
                    await handleFileUpload(event, {
                        uploadArea,
                        spinner: uploadArea.querySelector('.spinner'),
                        uploadIcon: uploadArea.querySelector('.upload-icon'),
                        checkmarkIcon: uploadArea.querySelector('.checkmark-icon'),
                    });
                } finally {
                    uploadArea.removeAttribute('aria-busy');
                    if (sourcePicker) sourcePicker.disabled = false;
                    if (replaceSource) replaceSource.disabled = false;
                    if (trigger === sourcePicker || trigger === sampleSource) {
                        const nextFocus = uploadArea.hasAttribute('data-filename') ? replaceSource : sourcePicker;
                        nextFocus?.focus();
                    }
                    fileUpload.value = '';
                }
            });
            if (sourcePicker) sourcePicker.disabled = false;
            if (sampleSource) sampleSource.disabled = false;
        }

        // Generation handlers.
        if (previewButton) previewButton.addEventListener('click', () => this.handleGeneration('preview'));
        if (fullGenerationButton) fullGenerationButton.addEventListener('click', () => this.handleGeneration('full'));

        // Navigation: "More Options" scrolls to the advanced panel, "Back to top"
        // returns to the top (prod app.js smoothScroll on these anchors).
        const advancedButton = document.getElementById('advancedButton');
        const goBackButton = document.getElementById('goBackButton');
        if (advancedButton && advancedButton.tagName !== 'SUMMARY') advancedButton.addEventListener('click', (e) => {
            e.preventDefault();
            const advanced = document.getElementById('advanced');
            const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
            advanced?.focus({ preventScroll: true });
            advanced?.scrollIntoView({ behavior });
        });
        if (goBackButton) goBackButton.addEventListener('click', (e) => {
            e.preventDefault();
            // The dashboard scrolls inside an overflow container, not the
            // window, so window.scrollTo is a no-op there. Scrolling the
            // topmost element into view works for both scroll models.
            const top = document.querySelector('.mode-back') || document.body;
            const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
            top.scrollIntoView({ behavior, block: 'start' });
            window.scrollTo({ top: 0, behavior });
        });

        // Hint icons: one delegated click handler covers both manifest-rendered
        // controls and the static prompt-area (prod js/ui/hints.js toggleHint).
        document.addEventListener('click', (e) => {
            if (e.target.classList?.contains('hint-icon')) toggleHint(e);
        });

        logDebug('Event bindings set up');
    }

    initializeFeatures() {
        initializeTheme();
        initializeDebugIndicator();
        initializeProgressTracking();
        // Prod helper-text system: data-helper elements drive #helperText on
        // hover/focus (messages from js/config/helper-messages.js).
        window.helperSystem = setupHelperText(
            this.elements.helperText,
            document.querySelectorAll('[data-helper]')
        );
        // Incompatible-feature warnings (prod parity); reads the generation
        // store and anchors warnings under the relevant manifest controls.
        initializeFeatureWarnings();
        initBuildMode();   // local-mode-only contributor editor (ST7); no-op otherwise
        if (new URLSearchParams(location.search).get('build') === '1') {
            document.getElementById('bmLaunch')?.click();
        }
        logDebug('Features initialized');
    }

    async handleGeneration(type) {
        const { showErrorNotification } = await import('../ui/helpers.js');
        const cost = parseInt(this.elements.estimatedCost?.textContent || '0', 10) || 0;
        try {
            await handleGeneration(type, { cost });
        } catch (error) {
            console.error(`Error during ${type} generation:`, error);
            showErrorNotification(error.message);
            if (this.elements.helperText) this.elements.helperText.innerHTML = error.message;
        }
    }
}
