const tooltipEl = document.getElementById('tooltip');

let tooltipTarget = null;
let tooltipTimer = null;
let volumeSaveDebounceTimer = null;

/**
 * Воспроизводит первый трек, если ничего не выбрано, или переключает Play/Pause.
 * @async
 */
async function playOrResume() {
    try {
        const tracks = await getCachedTracks();

        if (tracks.length === 0) return;

        await window.chrome.webview.hostObjects.musicLibrary.ResumeTrack();

        const currentIndex = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentTrackIndex();

        if (currentIndex < 0) {
            await window.chrome.webview.hostObjects.musicLibrary.PlayFirstIfNotPlaying();
        }

        const newIndex = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentTrackIndex();

        if (newIndex >= 0) {
            await updateUIByIndex(newIndex);
            showPauseButton();
            startProgressUpdate();
        }
    } catch (e) {
        console.error('Ошибка playOrResume:', e);
    }
}

/**
 * Ставит трек на паузу.
 * @async
 */
async function pause() {
    await window.chrome.webview.hostObjects.musicLibrary.PauseTrack();
    showPlayButton();
    stopProgressUpdate();
}

/**
 * Воспроизводит трек по пути.
 * @param {string} filePath - Путь файла.
 * @async
 */
async function playByPath(filePath) {
    const tracks = await getCachedTracks();
    if (tracks.length === 0) return;

    if (currentPlayingPath === filePath) {
        const state = await window.chrome.webview.hostObjects.musicLibrary.GetPlayerState();

        if (state === 1) {
            await window.chrome.webview.hostObjects.musicLibrary.PauseTrack();
            showPlayButton();
            stopProgressUpdate();
        } else {
            await window.chrome.webview.hostObjects.musicLibrary.ResumeTrack();
            const newState = await window.chrome.webview.hostObjects.musicLibrary.GetPlayerState();
            if (newState === 0) {
                await window.chrome.webview.hostObjects.musicLibrary.PlayTrack(filePath);
            }
            showPauseButton();
            startProgressUpdate();
        }
        return;
    }
    currentPlayingPath = filePath;

    const index = tracks.findIndex(t => t.FilePath === filePath);
    if (index === -1) return;

    removeTrackHighlight(lastTrackIndex);
    await window.chrome.webview.hostObjects.musicLibrary.PlayByIndex(index);
    addTrackHighlight(index);

    lastTrackIndex = index;
    showPauseButton();
    startProgressUpdate();
    updateUIByIndex(index);
}

/**
 * Воспроизводит первый трек в плейлисте, если ничего не выбрано, или переключает Play/Pause.
 * @async
 */
async function playPlaylist() {
    const tracksJson = await window.chrome.webview.hostObjects.musicLibrary.GetPlaylistTracksJson(currentPlaylistId);
    const tracks = JSON.parse(tracksJson);
    if (tracks.length === 0) return;

    const state = await window.chrome.webview.hostObjects.musicLibrary.GetPlayerState();
    const currentTrackPath = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentTrackPath();
    const isCurrentTrackInPlaylist = tracks.some(t => t.FilePath === currentTrackPath);

    if (state === 1 && isCurrentTrackInPlaylist) {
        await window.chrome.webview.hostObjects.musicLibrary.PauseTrack();
        showPlayButton();
        stopProgressUpdate();
        return;
    }

    if (isCurrentTrackInPlaylist) {
        await window.chrome.webview.hostObjects.musicLibrary.ResumeTrack();
    } else {
        await playByPath(tracks[0].FilePath);
    }

    showPauseButton();
    startProgressUpdate();
}

/**
 * Переключает трек.
 * @param {number} param - 0 = следующий, 1 = предыдущий.
 * @async
 */
async function flipTrack(param) {
    const tracks = await getCachedTracks();

    if (tracks.length === 0) return;

    removeTrackHighlight(lastTrackIndex);
    if (param === 0) {
        await window.chrome.webview.hostObjects.musicLibrary.PlayNext();
    } else if (param === 1) {
        await window.chrome.webview.hostObjects.musicLibrary.PlayPrevious();
    }

    lastTrackIndex = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentTrackIndex();
    currentPlayingPath = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentTrackPath();
    addTrackHighlight(lastTrackIndex);
    showPauseButton();
    startProgressUpdate();
    await updateUIForCurrentTrack();
}

/**
 * Обновляет интерфейс плеера данными текущего трека из C#.
 * @async
 */
async function updateUIForCurrentTrack() {
    const currentIndex = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentTrackIndex();
    if (currentIndex < 0) return;

    await updateUIByIndex(currentIndex);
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
    const lyricsEl = document.getElementById('now-playing__lyrics');
    if (track.Lyrics) {
        lyricsEl.textContent = track.Lyrics;
        lyricsEl.classList.remove('u-hidden');
    } else {
        lyricsEl.textContent = '';
        lyricsEl.classList.add('u-hidden');
    }

    coverImg.src = src;
    fullCoverImg.src = src;

    lastTrackIndex = index;
    refreshQueuePopupIfOpen();
}

/**
 * Переключает режим воспроизведения: последовательный / случайный.
 */
function toggleMode() {
    const btn = document.getElementById('btn-shuffle');
    const btn2 = document.querySelector('.playlist__buttons--toggle')
    const isActive = btn.classList.contains('active');

    if (isActive) {
        btn.classList.remove('active');
        btn2?.classList.remove('active');
        window.chrome.webview.hostObjects.musicLibrary.SetMode('sequential');
    } else {
        btn.classList.add('active');
        btn2?.classList.add('active');
        window.chrome.webview.hostObjects.musicLibrary.SetMode('shuffle');
    }
}

/**
 * Включает и выключает зацикливание трека.
 */
function toggleRepeat() {
    const btn = document.getElementById('btn-repeat');
    const isActive = btn.classList.contains('active');

    if (isActive) {
        btn.classList.remove('active');
    } else {
        btn.classList.add('active');
    }

    window.chrome.webview.hostObjects.musicLibrary.ToggleRepeatOne();
}

/**
 * Кнопка выключить и включить звук.
 */
function toggleVolume() {
    const volume = document.getElementById('player__volume-icon');
    const volumeNot = document.getElementById('player__volumeNot-icon');
    const slider = document.getElementById('player__volume-slider');
    const currentVolume = parseFloat(slider.value);

    if (currentVolume > 0) {
        volume.classList.add('u-hidden');
        volumeNot.classList.remove('u-hidden');
        savedVolume = currentVolume;
        slider.value = 0;
    }
    else {
        volume.classList.remove('u-hidden');
        volumeNot.classList.add('u-hidden');
        slider.value = savedVolume;;
    }

    changeVolume(slider.value);
}

/**
 * Изменяет громкость.
 * @param {number} value - Значение громкости (0–100).
 */
function changeVolume(value) {
    const volume = value / 100;
    const slider = document.getElementById('player__volume-slider');

    window.chrome.webview.hostObjects.musicLibrary.SetVolume(volume);
    slider.style.setProperty('--volume', `${value}%`);

    clearTimeout(volumeSaveDebounceTimer);
    volumeSaveDebounceTimer = setTimeout(async () => {
        await window.chrome.webview.hostObjects.musicLibrary.SetSetting('volume', String(value));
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
    await window.chrome.webview.hostObjects.musicLibrary.SetVolume(storedVolume / 100);

    const volumeIcon = document.getElementById('player__volume-icon');
    const volumeNotIcon = document.getElementById('player__volumeNot-icon');
    if (storedVolume > 0) {
        volumeIcon.classList.remove('u-hidden');
        volumeNotIcon.classList.add('u-hidden');
    } else {
        volumeIcon.classList.add('u-hidden');
        volumeNotIcon.classList.remove('u-hidden');
    }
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
    document.querySelectorAll('.play').forEach(el => el.classList.remove('u-hidden'));
    document.querySelectorAll('.pause').forEach(el => el.classList.add('u-hidden'));
    updatePlaylistPlayButton();
    updatePlaylistTrackHighlight();
}

/**
 * Показывает кнопку Pause, скрывает Play.
 */
function showPauseButton() {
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
        const current = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentPosition();
        const total = await window.chrome.webview.hostObjects.musicLibrary.GetTotalDuration();
        const slider = document.getElementById('time-progress');
        const percent = total > 0 ? (current / total) * 100 : 0;

        slider.max = total;
        slider.value = current;
        slider.style.setProperty('--volume', `${percent}%`);
        document.querySelector('#player__time--elapsed').textContent = formatTime(current);

        if (total > 0 && current >= total - 0.5) {
            stopProgressUpdate();
            removeTrackHighlight(lastTrackIndex);
            await window.chrome.webview.hostObjects.musicLibrary.PlayNext();

            lastTrackIndex = await window.chrome.webview.hostObjects.musicLibrary.GetCurrentTrackIndex();
            addTrackHighlight(lastTrackIndex);
            await updateUIByIndex(lastTrackIndex);
            showPauseButton();
            startProgressUpdate();
        }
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