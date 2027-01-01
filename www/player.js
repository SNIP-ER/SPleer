const tooltipEl = document.getElementById('tooltip');
const VOLUME_ANIMATION_MS = 100;

let volumeFrame = null;
let volumeTarget = 0;
let tooltipTarget = null;
let tooltipTimer = null;
let volumeSaveDebounceTimer = null;
let updateInterval;
let savedVolume = 40;
let lyricsPath = null;
let lyricsTimer = null;

/**
 * Приводит интерфейс к состоянию плеера: подсветка, данные трека, Play/Pause, прогресс.
 * Вызывается после любой команды воспроизведения, а из C# после автопереключения.
 * @async
 */
async function syncPlayer() {
    const index = await bridge.GetCurrentTrackIndex();
    const playing = await bridge.GetPlayerState() === 1;

    removeTrackHighlight(lastTrackIndex);
    addTrackHighlight(index);
    await updateUIByIndex(index);

    if (playing) {
        showPauseButton();
        startProgressUpdate();
    } else {
        showPlayButton();
        stopProgressUpdate();
    }
}

/** 
 * Запускает выбранный трек или снимает с паузы. 
 * @async
 */
async function playOrResume() {
    if ((await getCachedTracks()).length === 0) return;

    await bridge.Play();
    await syncPlayer();
}

/** 
 * Ставит трек на паузу. 
 * @async
 */
async function pause() {
    await bridge.Pause();
    await syncPlayer();
}

/** 
 * Запускает трек; повторный клик по текущему ставит на паузу или продолжает.
 * @param {string} filePath - путь трека.
 * @param {string[]} [order] - Порядок списка, из которого запущен трек.
 * @async 
 */
async function playByPath(filePath, order, context) {
    const index = (await getCachedTracks()).findIndex(t => t.FilePath === filePath);
    if (index === -1) return;

    if (await bridge.GetCurrentTrackPath() !== filePath) {
        if (order) {
            await applyActiveOrder(order);
            playingContext = context;
        }
        await bridge.PlayByIndex(index);
    }
    else if (await bridge.GetPlayerState() === 1) await bridge.Pause();
    else await bridge.Play();

    await syncPlayer();
}

/** 
 * Кнопка Play открытого плейлиста: дальше играет этот плейлист.
 * @async
 */
async function playPlaylist() {
    let tracks = JSON.parse(await bridge.GetPlaylistTracksJson(currentPlaylistId));
    if (tracks.length === 0) return;

    const { column, ascending } = sortConfigs.playlist;
    if (column) tracks = sortTracksArray(tracks, column, ascending);

    const order = tracks.map(t => t.FilePath);
    await applyActiveOrder(order);
    playingContext = `playlist:${currentPlaylistId}`;

    const current = await bridge.GetCurrentTrackPath();
    await playByPath(order.includes(current) ? current : order[0]);
}

/** 
 * Переключает трек.
 * @param {number} param - 0 = следующий, 1 = предыдущий.
 * @async 
 */
async function flipTrack(param) {
    if ((await getCachedTracks()).length === 0) return;

    if (param === 0) await bridge.PlayNext();
    else await bridge.PlayPrevious();

    await syncPlayer();
}

/**
 * Обновляет интерфейс плеера (обложка, название, артист, время) по индексу трека.
 * @param {number} index - Индекс трека.
 * @async
 */
async function updateUIByIndex(index) {
    const tracks = await getCachedTracks();

    if (index < 0 || index >= tracks.length) return;

    document.getElementById('player__cover-img').classList.remove('u-hidden');
    document.getElementById('player__cover').classList.remove('u-hidden');

    const track = tracks[index];
    const coverImg = document.querySelector('#player__cover-img');
    const fullCoverImg = document.querySelector('#now-playing__cover-img');
    const src = getTrackCoverSrc(track);

    setText(document.querySelector('#player__title'), track.Title);
    setText(document.querySelector('#player__artist'), track.Artist);
    document.querySelector('#player__time--total').textContent = track.DurationFormatted;
    setText(document.querySelector('#now-playing__title'), track.Title);
    setText(document.querySelector('#now-playing__artist'), track.Artist);
    await showLyrics(track.FilePath);

    coverImg.src = src;
    fullCoverImg.src = src;

    lastTrackIndex = index;
    refreshQueuePopupIfOpen();
}

/**
 * Показывает текст трека и подсвечивает текущую строку, если есть таймкоды.
 * @param {string} path - путь трека.
 * @async
 */
async function showLyrics(path) {
    if (path === lyricsPath) return; // пауза не сбрасывает прокрутку
    lyricsPath = path;
    clearInterval(lyricsTimer);

    const box = document.getElementById('now-playing__lyrics');
    box.replaceChildren();
    box.classList.add('u-hidden');

    const lyrics = JSON.parse(await bridge.GetLyricsJson(path));
    if (path !== lyricsPath || !lyrics) return; // трек уже переключили

    const rows = lyrics.Lines.map(line => {
        const row = document.createElement('div');
        row.textContent = line.Text || '\u00a0';
        if (lyrics.IsSynced) row.onclick = () => bridge.SeekTo(line.Time);
        return row;
    });
    box.append(...rows);
    box.classList.toggle('synced', lyrics.IsSynced);
    box.classList.remove('u-hidden');
    box.scrollTop = 0;

    if (!lyrics.IsSynced) return;

    let active = -1;
    lyricsTimer = setInterval(async () => {
        const position = await bridge.GetCurrentPosition();
        if (path !== lyricsPath) return;
        const index = lyrics.Lines.findLastIndex(l => l.Time <= position + 0.2);
        if (index === active) return;

        rows[active]?.classList.remove('active');
        active = index;
        const row = rows[active];
        if (!row) return;
        row.classList.add('active');
        box.scrollTo({ top: row.offsetTop - (box.clientHeight - row.clientHeight) / 2, behavior: 'smooth' });
    }, 200);
}

/**
 * Переключает режим воспроизведения: последовательный / случайный.
 */
function toggleMode() {
    const isShuffle = document.getElementById('btn-shuffle').classList.toggle('active');
    document.querySelector('.playlist__buttons--toggle')?.classList.toggle('active', isShuffle);
    bridge.SetMode(isShuffle ? 'shuffle' : 'sequential');
}

/**
 * Включает и выключает зацикливание трека.
 */
function toggleRepeat() {
    document.getElementById('btn-repeat').classList.toggle('active');
    bridge.ToggleRepeatOne();
}

/**
 * Кнопка выключить и включить звук.
 */
function toggleVolume() {
    const slider = document.getElementById('player__volume-slider');
    const current = volumeFrame !== null ? volumeTarget : parseFloat(slider.value);

    if (current > 0) {
        savedVolume = current;
        animateVolume(0);
    } else {
        animateVolume(savedVolume);
    }
}

/**
 * Плавно меняет громкость до указанного значения.
 * @param {number} to - Целевая громкость (0–100).
 */
function animateVolume(to) {
    stopVolumeAnimation();

    const slider = document.getElementById('player__volume-slider');
    const from = parseFloat(slider.value);
    const start = performance.now();
    volumeTarget = to;

    const step = now => {
        const t = Math.min(1, Math.max(0, (now - start) / VOLUME_ANIMATION_MS));
        const eased = 1 - (1 - t) ** 3; // быстрый старт, мягкий конец

        slider.value = from + (to - from) * eased;
        volumeFrame = t < 1 ? requestAnimationFrame(step) : null;
        changeVolume(slider.value);
    };

    volumeFrame = requestAnimationFrame(step);
}

/**
 * Остановка анимации изменения громкости.
 */
function stopVolumeAnimation() {
    cancelAnimationFrame(volumeFrame);
    volumeFrame = null;
}

/**
 * Показывает значок громкости или выключенного звука.
 * @param {number|string} value - Громкость (0–100).
 */
function updateVolumeIcon(value) {
    const muted = Number(value) <= 0;
    document.getElementById('player__volume-icon').classList.toggle('u-hidden', muted);
    document.getElementById('player__volumeNot-icon').classList.toggle('u-hidden', !muted);
}

// Пользователь взялся за ползунок: анимация не должна ему мешать
document.getElementById('player__volume-slider')
    .addEventListener('pointerdown', stopVolumeAnimation);

/**
 * Изменяет громкость.
 * @param {number} value - Значение громкости (0–100).
 */
function changeVolume(value) {
    const volume = value / 100;
    const slider = document.getElementById('player__volume-slider');

    bridge.SetVolume(volume);
    slider.style.setProperty('--volume', `${value}%`);
    updateVolumeIcon(volumeFrame !== null ? volumeTarget : value);

    clearTimeout(volumeSaveDebounceTimer);
    volumeSaveDebounceTimer = setTimeout(async () => {
        await bridge.SetSetting('volume', String(value));
    }, 300);
}

/**
 * Восстанавливает сохранённую громкость плеера и применяет её.
 * @param {Object} savedSettings - Сохранённые настройки, полученные через getSavedSettings.
 * @async
 */
async function initVolume(savedSettings) {
    const volumeSlider = document.getElementById('player__volume-slider');
    const storedVolume = savedSettings.volume ? parseFloat(savedSettings.volume) : 40;

    savedVolume = storedVolume > 0 ? storedVolume : 40;
    volumeSlider.value = storedVolume;
    volumeSlider.style.setProperty('--volume', `${storedVolume}%`);
    await bridge.SetVolume(storedVolume / 100);

    updateVolumeIcon(storedVolume);
}

/**
 * Передаёт в CSS позицию мыши над ползунком (переменная --hover, в %).
 * Полоса между --volume и --hover подсвечивается в ::before.
 * @param {string[]} sliderIds - id ползунков.
 */
function initSliderHover(sliderIds) {
    sliderIds.forEach(id => {
        const slider = document.getElementById(id);
        if (!slider) return;

        slider.style.setProperty('--hover', '0%');

        slider.addEventListener('mousemove', e => {
            const rect = slider.getBoundingClientRect();
            const p = ((e.clientX - rect.left) / rect.width) * 100;
            
            slider.style.setProperty('--hover', `${Math.max(0, Math.min(100, p))}%`);
        });

        slider.addEventListener('mouseleave', () => {
            slider.style.setProperty('--hover', '0%');
        });
    });
}

initSliderHover(['player__volume-slider', 'time-progress']);

/**
 * Показывает кнопку Play, скрывает Pause.
 */
function showPlayButton() {
    document.body.classList.remove('is-playing');
    document.querySelectorAll('.play').forEach(el => el.classList.remove('u-hidden'));
    document.querySelectorAll('.pause').forEach(el => el.classList.add('u-hidden'));
    updatePlaylistPlayButton();
    updatePlaylistTrackHighlight();
}

/**
 * Показывает кнопку Pause, скрывает Play.
 */
function showPauseButton() {
    document.body.classList.add('is-playing');
    document.querySelectorAll('.play').forEach(el => el.classList.add('u-hidden'));
    document.querySelectorAll('.pause').forEach(el => el.classList.remove('u-hidden'));
    updatePlaylistPlayButton();
    updatePlaylistTrackHighlight();
}

/**
 * Запускает периодическое обновление ползунка прогресса и времени трека.
 */
function startProgressUpdate() {
    stopProgressUpdate();

    updateInterval = setInterval(async () => {
        const current = await bridge.GetCurrentPosition();
        const total = await bridge.GetTotalDuration();
        const slider = document.getElementById('time-progress');
        const percent = total > 0 ? (current / total) * 100 : 0;

        slider.max = total;
        slider.value = current;
        slider.style.setProperty('--volume', `${percent}%`);
        document.querySelector('#player__time--elapsed').textContent = formatTime(current);
    }, 500);
}

/**
 * Останавливает обновление ползунка прогресса.
 */
function stopProgressUpdate() {
    if (updateInterval) {
        clearInterval(updateInterval);
        updateInterval = null;
    }
}

/**
 * Снимает подсветку с указанного трека в библиотеке.
 * @param {number} index - Индекс трека.
 */
function removeTrackHighlight(index) {
    if (index >= 0) {
        const el = document.getElementById(`track-number-${index}`);
        if (el) el.classList.remove('library__number--active');
    }
}

/**
 * Добавляет подсветку указанному треку в библиотеке.
 * @param {number} index - Индекс трека.
 */
function addTrackHighlight(index) {
    const el = document.getElementById(`track-number-${index}`);
    if (el) el.classList.add('library__number--active');
}

/**
 * Показывает подсказку у элемента:
 * над ним, если он в нижней половине окна, иначе под ним.
 * @param {string} text - Текст подсказки.
 * @param {DOMRect} rect - Прямоугольник элемента, к которому привязана подсказка.
 * @param {number} [x] - Центр подсказки по X (по умолчанию центр элемента).
 */
function showTooltip(text, rect, x = rect.left + rect.width / 2) {
    tooltipEl.textContent = text;
    tooltipEl.classList.add('visible');

    const tip = tooltipEl.getBoundingClientRect();
    const above = rect.top + rect.height / 2 > window.innerHeight / 2;
    const top = above ? rect.top - tip.height - 12 : rect.bottom + 12;
    const left = Math.max(
        6, 
        Math.min(x - tip.width / 2, 
        window.innerWidth - tip.width - 6)
    );

    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
}

/**
 * Скрывает подсказку и отменяет отложенный показ.
 */
function hideTooltip() {
    clearTimeout(tooltipTimer);
    tooltipTarget = null;
    tooltipEl.classList.remove('visible');
}

// Обработчик перемотки трека
document.getElementById('time-progress').addEventListener('input', async (e) => {
    const slider = e.target;
    slider.style.setProperty('--volume', `${(slider.value / slider.max) * 100}%`);
    await bridge.SeekTo(parseFloat(slider.value));
});

document.addEventListener('mouseover', e => {
    const el = e.target.closest('[data-i18n-tooltip]');
    if (!el || el === tooltipTarget) return;

    hideTooltip();
    tooltipTarget = el;
    tooltipTimer = setTimeout(() => {
        const key = (el.classList.contains('active') && el.dataset.i18nTooltipActive) 
            || el.dataset.i18nTooltip;
        showTooltip(t(key), el.getBoundingClientRect());
    }, 450);
});

document.addEventListener('mouseout', e => {
    if (tooltipTarget && !tooltipTarget.contains(e.relatedTarget)) hideTooltip();
});

document.addEventListener('mousedown', hideTooltip, true);

const timeSlider = document.getElementById('time-progress');

timeSlider.addEventListener('mousemove', e => {
    if (document.getElementById('player__time--total').textContent === '00:00') 
        return hideTooltip();

    const rect = timeSlider.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));

    showTooltip(formatTime(ratio * parseFloat(timeSlider.max)), rect, e.clientX);
});

timeSlider.addEventListener('mouseleave', hideTooltip);