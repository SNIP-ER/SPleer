const LOADING_DELAY_MS = 400;

let searchDebounceTimer = null;
let globalSearchQuery = '';
let loadingIndicatorTimer = null;
let loadingIndicatorVisible = false;
let libraryView = { key: null, paths: [] };
let playingContext = 'library';


/**
 * Показывает индикатор загрузки, если скан длится дольше LOADING_DELAY_MS.
 */
function beginLoading() {
    clearTimeout(loadingIndicatorTimer);
    loadingIndicatorTimer = setTimeout(async () => {
        // Скан мог закончиться, пока шла задержка
        if (!await bridge.IsScanning()) {
            endLoading();
            return;
        }

        loadingIndicatorVisible = true;
        showLoadingIndicator();
    }, LOADING_DELAY_MS);
}

/**
 * Отменяет отложенный показ и убирает индикатор загрузки.
 */
function endLoading() {
    clearTimeout(loadingIndicatorTimer);
    loadingIndicatorTimer = null;
    libraryView.key = null;
    loadingIndicatorVisible = false;
    document.getElementById('library-loading')?.remove();
}

/**
 * Заменяет список треков надписью о загрузке.
 */
function showLoadingIndicator() {
    libraryView.key = null;
    document.querySelector('#library__body').innerHTML =
        `<div class='library__loading' id='library-loading' data-i18n='library.loading'>${t('library.loading')}</div>`;
}

/**
 * Загружает библиотеку треков и отображает первый трек, если библиотека не пуста.
 * @async
 */
async function initLibrary() {
    if (await bridge.IsScanning()) beginLoading();
    
    await loadFolders();
    await refreshView('library');
    showPlayButton();
    toggleControl(0);
    await showFirstTrackIfIdle();
}

/**
 * Общий пайплайн: получить треки → отфильтровать по поиску →
 * отсортировать → применить порядок → отрисовать.
 * @param {'library'|'playlist'} context - Какое представление сортируется.
 * @async
 */
async function refreshView(context) {
    const config = sortConfigs[context];
    const allTracks = await config.fetch();

    let key = null;
    if (context === 'library') {
        key = `${tracksVersion}|${currentFolder}|${globalSearchQuery}|${config.column}|${config.ascending}`;
        if (key === libraryView.key) return; // список на экране уже актуален
    }

    let tracks = allTracks;

    if (context === 'library') {
        tracks = currentFolder !== null
            ? tracks.filter(t => t.Folder === currentFolder)
            : tracks.filter(t => !t.IsDuplicate);
    }

    if (globalSearchQuery) {
        const q = globalSearchQuery.toLowerCase();
        tracks = tracks.filter(t =>
            t.Title.toLowerCase().includes(q) ||
            t.Artist.toLowerCase().includes(q) ||
            t.Album.toLowerCase().includes(q)
        );
    }

    if (config.column) {
        tracks = sortTracksArray(tracks, config.column, config.ascending);
    }

    const paths = tracks.map(t => t.FilePath);

    if (context === 'library') libraryView = { key, paths };

    // Если плеер играет по этому списку, сортировка и поиск меняют и порядок воспроизведения
    const viewContext = context === 'library' ? 'library' : `playlist:${currentPlaylistId}`;
    if (viewContext === playingContext && paths.length > 0) {
        await applyActiveOrder(paths);
        refreshQueuePopupIfOpen();
    }

    config.render(tracks);

    if (context === 'playlist') {
        await updatePlaylistTrackHighlight();
    }
}

/**
 * Вызывается из C# при изменении состава файлов в папке с музыкой.
 * @async
 */
async function onLibraryChanged() {
    try {
        await refreshTracksCache();   // до любой отрисовки
    } 
    finally {
        endLoading();                 // индикатор снимается даже при ошибке запроса
    }

    if (await bridge.GetCurrentTrackPath()) {
        lastTrackIndex = await bridge.GetCurrentTrackIndex();
    }

    await loadFolders();
    await refreshView('library');

    lyricsPath = null;
    await showFirstTrackIfIdle();

    const currentPath = await bridge.GetCurrentTrackPath();
    if (currentPath) await showLyrics(currentPath);

    const playlistsTab = document.getElementById('playlists');
    if (playlistsTab && !playlistsTab.classList.contains('u-hidden')) {
        await loadPlaylists();
    }
    if (currentPlaylistId !== null) {
        await refreshView('playlist');
    }
}

/**
 * Если трек ещё не выбран, показывает первый.
 * При пустой библиотеке прячет обложку.
 * @async
 */
async function showFirstTrackIfIdle() {
    const tracks = await getCachedTracks();
    const isEmpty = tracks.length === 0;
    document.getElementById('player__cover-img').classList.toggle('u-hidden', isEmpty);
    document.getElementById('player__cover').classList.toggle('u-hidden', isEmpty);
    if (isEmpty || await bridge.GetCurrentTrackPath()) return;

    const first = tracks.findIndex(t => !t.IsDuplicate);
    await bridge.SetCurrentTrackIndex(first);
    await updateUIByIndex(first);
    addTrackHighlight(first);
}

/**
 * Фильтрует отображаемые треки по поисковому запросу (с небольшой задержкой при вводе).
 * @param {string} query - Текст поиска.
 */
function searchTracks(query) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(async () => {
        globalSearchQuery = query.trim();
        await refreshView('library');

        if (currentPlaylistId !== null) {
            await refreshView('playlist');
        }
    }, 200);
}

// Esc в поиске: очистить запрос и убрать фокус
document.getElementById('search-input').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;

    e.target.value = '';
    e.target.blur();
    searchTracks('');
});

/**
 * Переключает сортировку колонки: по возрастанию -> по убыванию -> исходный порядок.
 * @param {'library'|'playlist'} context - Какое представление сортируется.
 * @param {string} column - Поле: title, artist, album, duration.
 * @async
 */
async function sortByColumn(context, column) {
    const config = sortConfigs[context];

    if (config.column !== column) {
        config.column = column;
        config.ascending = true;
    } else if (config.ascending) {
        config.ascending = false;
    } else {
        config.column = null;
        config.ascending = true;
    }

    updateSortIndicators(config);
    await refreshView(context);
}

/**
 * Сортирует переданный массив треков по указанному полю.
 * @param {Array<Object>} tracksArray - Массив треков для сортировки.
 * @param {string} column - Поле сортировки: title, artist, album или duration.
 * @param {boolean} ascending - true — по возрастанию, false — по убыванию.
 * @returns {Array<Object>} Новый отсортированный массив (исходный не изменяется).
 */
function sortTracksArray(tracksArray, column, ascending) {
    const collator = new Intl.Collator('ru');
    const comparators = {
        artist: (a, b) => collator.compare(a.Artist, b.Artist),
        album: (a, b) => collator.compare(a.Album, b.Album),
        duration: (a, b) => a.DurationSeconds - b.DurationSeconds,
        title: (a, b) => collator.compare(a.Title, b.Title),
    };
    const compare = comparators[column] ?? comparators.title;
    return [...tracksArray].sort((a, b) => ascending ? compare(a, b) : compare(b, a));
}

/**
 * Обновляет визуальные индикаторы (стрелки) сортировки у заголовков колонок текущего контекста.
 * @param {Object} config - Конфиг контекста из sortConfigs (library или playlist).
 */
function updateSortIndicators(config) {
    const container = document.querySelector(config.headerContainer);
    if (!container) return;

    container.querySelectorAll('.sortable').forEach(el => {
        el.classList.remove('sort-active', 'sort-desc');
    });

    const activeHeader = container.querySelector(`[data-sort="${config.column}"]`);
    if (activeHeader) {
        activeHeader.classList.add('sort-active');
        if (!config.ascending) activeHeader.classList.add('sort-desc');
    }
}

/**
 * Отрисовывает список треков библиотеки.
 * @param {Array<Object>} tracks - Массив треков для отображения.
 */
function renderLibraryRows(tracks) {
    const container = document.querySelector('#library__body');
    container.innerHTML = '';

    if (loadingIndicatorVisible) {
        showLoadingIndicator();
        return;
    }

    const libraryIndex = new Map((cachedTracks ?? []).map((t, i) => [t.FilePath, i]));
    const order = tracks.map(t => t.FilePath);

    tracks.forEach((track, index) => {
        const id = libraryIndex.get(track.FilePath);
        const row = document.createElement('div');
        const coverSrc = getTrackCoverSrc(track);

        row.className = 'library__row';
        row.id = `track-row-${id}`;
        row.innerHTML = `
            <div class='library__text library__text--cell library__col--number' id='track-number-${id}'>
                <span class='library__number'>${index + 1}</span>
                <img class='library__play-icon' src='Image/play.svg'>
                <img class='library__pause-icon' src='Image/pause.svg'>
            </div>
            <div class='library__text library__text--cell library__col--title'>
                <img class='library__cover' src='${coverSrc}'>
                <span class='marquee'>${escapeHtml(track.Title)}</span>
            </div>
            <div class='marquee library__text library__text--cell library__col--artist'>${escapeHtml(track.Artist)}</div>
            <div class='marquee library__text library__text--cell library__col--album'>${escapeHtml(track.Album) || '—'}</div>
            <div class='library__col--queue icon-btn cursor-pointer' data-i18n-tooltip="tooltip.addToQueue"><img src='Image/add-queue.svg'></div>
            <div class='library__text library__text--time'>${track.DurationFormatted}</div>
        `;
        row.addEventListener('click', () => playByPath(track.FilePath, order, 'library'));
        row.querySelector('.library__col--queue').addEventListener('click', (e) => onQueueButtonClick(e, track.FilePath));
        container.appendChild(row);
    });

    if (!cachedTracks?.length) {
        document.getElementById('player__cover-img').classList.add('u-hidden');
        document.getElementById('player__cover').classList.add('u-hidden');
    }

    addTrackHighlight(lastTrackIndex);
    activateMarquees(document.getElementById('library__body'));
}