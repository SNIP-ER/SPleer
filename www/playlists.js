let playlistSearchDebounceTimer = null;
let cachedPopupPlaylists = [];
let cachedPopupCurrentTrackPath = null;
let popupRenderSeq = 0;

/**
 * Показ содержимого плейлиста.
 * @async
 */
async function openPlaylist(id) {
    currentPlaylistId = id;
    
    const playlist = JSON.parse(await bridge.GetPlaylistsJson()).find(p => p.Id === id);
    if (!playlist) return;

    const tracks = JSON.parse(await bridge.GetPlaylistTracksJson(id));
    const coverSrc = await getPlaylistCoverSrc(playlist);
    const shuffleClass = document.getElementById('btn-shuffle').classList.contains('active') ? ' active' : '';

    const container = document.getElementById('open-playlist-content');
    container.innerHTML = ''

    const title = document.createElement('div');
    title.className = 'container';
    title.innerHTML = `
        <div class='playlist__header'>
            <div class='playlist__header--cover cursor-pointer'><img src='${coverSrc}'></div>

            <div class='playlist__header--title'>
                <div class='marquee cursor-pointer playlist__header--text' contenteditable='true' onblur='getSelection().removeAllRanges(); renamePlaylist(${id}, this.textContent)'>${escapeHtml(playlist.Name)}</div>

                <div class='playlist__header--info'>
                    <div class='playlist__info--text'>${t('playlist.tracks', { count: tracks.length })}</div>
                    <div class='separator'></div>
                    <div class='playlist__info--text'>${formatTotalDuration(tracks)}</div>
                </div>

                <div class='playlist__buttons'>
                    <div class='cursor-pointer playlist-play playlist__buttons--play'role="button" tabindex="0" onclick="playPlaylist()"><div class='playlist__icon playlist__play'></div><span class='playlist__buttons--label'>${t('playlist.play')}</span></div>
                    <div class='cursor-pointer playlist-pause playlist__buttons--play' role="button" tabindex="0" onclick="pause()"><div class='playlist__icon playlist__pause'></div><span class='playlist__buttons--label'>${t('playlist.stop')}</span></div>
                    <div class='cursor-pointer playlist__buttons--toggle ${shuffleClass}' role="button" tabindex="0" onclick="toggleMode()"><img src='Image/toggle.svg'></div>
                    <div class='cursor-pointer playlist__buttons--toggle special' role="button" tabindex="0" onclick="deletePlaylist(${id})"><img src='Image/recycleBin.svg'></div>
                </div>
            </div>
        </div>

        <div class='playlist--library__row--header'>
            <div class='playlist__col'>#</div>
            <div class='playlist__col sortable' data-sort='title' onclick="sortByColumn('playlist', 'title')">${t('title')}<span class='sort-arrow'></span></div>
            <div class='playlist__col sortable' data-sort='artist' onclick="sortByColumn('playlist', 'artist')">${t('artist')}<span class='sort-arrow'></span></div>
            <div class='playlist__col sortable' data-sort='album' onclick="sortByColumn('playlist', 'album')">${t('album')}<span class='sort-arrow'></span></div>
            <div></div>
            <div></div>
            <div class='playlist__col sortable' data-sort='duration' onclick="sortByColumn('playlist', 'duration')"><img src="Image/time.svg"><span class='sort-arrow'></span></div>
        </div>
    `;
    container.appendChild(title);
    updateSortIndicators(sortConfigs.playlist);

    initPlaylistCover(container.querySelector('.playlist__header--cover'), playlist);

    const titleElement = document.querySelector('.playlist__header--text');
    if (titleElement) {
        titleElement.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                titleElement.blur();
            }
        });
    }

    activateMarquees(document.getElementById('open-playlist-content'));

    const body = document.createElement('div');
    body.className = 'scrollbar-thin'
    body.id = 'playlist__tracks-body';
    container.appendChild(body);

    await refreshView('playlist');
    await updatePlaylistPlayButton();
}

/**
 * Обновляет кнопку Play/Pause в открытом плейлисте независимо от основного плеера.
 * @async
 */
async function updatePlaylistPlayButton() {
    if (currentPlaylistId === null) return;

    const playBtn = document.querySelector('.playlist-play');
    const pauseBtn = document.querySelector('.playlist-pause');
    if (!playBtn || !pauseBtn) return;

    const state = await bridge.GetPlayerState();
    const currentTrackPath = await bridge.GetCurrentTrackPath();

    const tracksJson = await bridge.GetPlaylistTracksJson(currentPlaylistId);
    const tracks = JSON.parse(tracksJson);
    const isCurrentTrackInPlaylist = tracks.some(t => t.FilePath === currentTrackPath);

    const isPlayingThisPlaylist = state === 1 && isCurrentTrackInPlaylist;

    playBtn.classList.toggle('u-hidden', isPlayingThisPlaylist);
    pauseBtn.classList.toggle('u-hidden', !isPlayingThisPlaylist);
}

/**
 * Отрисовывает список треков в открытом плейлисте.
 * @param {Array<Object>} tracks - Массив треков плейлиста.
 * @param {number} playlistId - ID плейлиста (нужен для кнопки удаления трека).
 */
function renderPlaylistRows(tracks, playlistId) {
    const body = document.getElementById('playlist__tracks-body');
    if (!body) return;

    body.innerHTML = '';

    const order = tracks.map(t => t.FilePath);
    tracks.forEach((track, index) => {
        const coverSrc = getTrackCoverSrc(track);

        const row = document.createElement('div');
        row.className = 'cursor-pointer playlist--library__row';
        row.innerHTML = `
            <div class='playlist--library__text playlist--library__col--number' id='playlist-track-number-${index}'>
                <span class='library__number'>${index + 1}</span>
                <img class='library__play-icon' src='Image/play.svg'>
                <img class='library__pause-icon' src='Image/pause.svg'>
            </div>
            <div class='playlist--library__text playlist--library__col--title'>
                    <img class='library__cover' src='${coverSrc}'>
                    <span class='marquee'>${escapeHtml(track.Title)}</span>
            </div>
            <div class='playlist--library__text playlist--library__col--artist marquee'>${escapeHtml(track.Artist)}</div>
            <div class='playlist--library__text playlist--library__col--album marquee'>${escapeHtml(track.Album) || '—'}</div>
            <div class='cursor-pointer icon-btn playlist--library__queue-btn' data-i18n-tooltip="tooltip.addToQueue"><img src='Image/add-queue.svg'></div>
            <div class='cursor-pointer popup-item__check playlist__remove-btn'><img src='Image/check.svg'></div>
            <div class='playlist--library__text playlist--library__text--time'>${track.DurationFormatted}</div>
        `;
        row.addEventListener('click', () => playByPath(track.FilePath, order, `playlist:${playlistId}`));
        row.querySelector('.playlist--library__queue-btn')
            .addEventListener('click', (e) => onQueueButtonClick(e, track.FilePath));
        row.querySelector('.playlist__remove-btn').addEventListener('click', (e) => {
            e.stopPropagation(); // не запускать трек
            removeFromPlaylist(playlistId, track.FilePath);
        });
        body.appendChild(row);
    });

    activateMarquees(document.getElementById('playlist__tracks-body'));
}

/**
 * Вычисляет общую длительность треков и возвращает строку в формате "Xh Ym" или "Ym".
 * @param {Array} tracks - Массив треков с полем Duration.
 * @returns {string} Отформатированная длительность.
 */
function formatTotalDuration(tracks) {
    const totalSeconds = tracks.reduce((sum, t) => sum + t.DurationSeconds, 0);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    if (hours > 0) {
        return `${hours}${t('playlist.h')} ${minutes}${t('playlist.m')}`;
    }
    return `${minutes}${t('playlist.m')}`;
}

/**
 * Снимает подсветку со всех треков в открытом плейлисте.
 */
function clearPlaylistTrackHighlight() {
    document.querySelectorAll('#playlist__tracks-body .library__number--active')
        .forEach(el => el.classList.remove('library__number--active'));
}

/**
 * Подсвечивает трек в открытом плейлисте, если он сейчас играет.
 * @async
 */
async function updatePlaylistTrackHighlight() {
    if (currentPlaylistId === null) return;

    clearPlaylistTrackHighlight();

    const currentTrackPath = await bridge.GetCurrentTrackPath();
    if (!currentTrackPath) return;

    const tracksJson = await bridge.GetPlaylistTracksJson(currentPlaylistId);
    const tracks = JSON.parse(tracksJson);
    const index = tracks.findIndex(t => t.FilePath === currentTrackPath);

    if (index >= 0) {
        const el = document.getElementById(`playlist-track-number-${index}`);
        if (el) el.classList.add('library__number--active');
    }
}

/**
 * Определяет URL обложки плейлиста: собственная обложка, обложка первого трека или заглушка.
 * @param {PlaylistData} playlist - Объект плейлиста. 
 * @returns {Promise<string>} URL изображения для отображения.
 * @async
 */
async function getPlaylistCoverSrc(playlist) {
    if (playlist.CoverPath) {
        const exists = await bridge.FileExists(playlist.CoverPath);
        if (exists) {
            const lastModified = await bridge.GetFileLastModified(playlist.CoverPath);
            return coverUrl(playlist.CoverPath, lastModified);
        }
    }

    const firstTrackCover = await bridge.GetFirstTrackCoverPath(playlist.Id);
    if (firstTrackCover) return coverUrl(firstTrackCover);

    return 'Image/no-cover.svg';
}

/**
 * Клик по обложке меняет картинку; корзина возвращает обложку первого трека.
 * @param {HTMLElement} coverElement - Контейнер обложки плейлиста.
 * @param {PlaylistData} playlist - Актуальный объект плейлиста.
 */
function initPlaylistCover(coverElement, playlist) {
    coverElement.addEventListener('click', () => bridge.PickPlaylistCover(playlist.Id));

    if (!playlist.CoverPath) return;

    const removeBtn = document.createElement('div');
    removeBtn.className = 'playlist__header--cover-remove';
    removeBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await bridge.RemovePlaylistCover(playlist.Id);
        await openPlaylist(playlist.Id);
    });
    coverElement.appendChild(removeBtn);
}

/** 
 * Вызывается из C# после выбора новой обложки. 
 * @param {number} playlistId - ID плейлиста.
 * @async
 */
async function onPlaylistCoverChanged(playlistId) {
    if (currentPlaylistId === playlistId) await openPlaylist(playlistId);
}

/**
 * Создание плейлиста.
 * @async
 */
async function createPlaylist() {
    await bridge.CreatePlaylist(t('playlist.newName'));
    await loadPlaylists(); // Обновить список
    
    const popup = document.getElementById('player__add-popup');
    if (!popup.classList.contains('u-hidden')) {
        openPlaylistsList();
    }
}

/**
 * Сохраняет новое название плейлиста.
 * @param {number} playlistId - ID плейлиста.
 * @param {string} newName - Новое название плейлиста.
 * @async
 */
async function renamePlaylist(playlistId, newName) {
    if (!newName.trim()) return;

    await bridge.RenamePlaylist(playlistId, newName.trim());
}

/**
 * Удаление плейлиста.
 * @param {number} playlistId - Номер плейлиста.
 * @async
 */
async function deletePlaylist(playlistId) {
    await bridge.DeletePlaylist(playlistId);
    toggleTab(1); 
}

/**
 * Добавляет текущий трек в выбранный плейлист.
 * @param {number} playlistId - ID плейлиста.
 * @async
 */
async function addToPlaylist(playlistId) {
    const currentTrackPath = await bridge.GetCurrentTrackPath();
    if (!currentTrackPath) {
        return;
    }

    await bridge.AddTrackToPlaylist(playlistId, currentTrackPath);
    openPlaylistsList();
    loadPlaylists();

    if (currentPlaylistId === playlistId) await openPlaylist(playlistId);
}

/**
 * Удаляет трек из выбранного плейлиста.
 * @param {number} playlistId - ID плейлиста.
 * @param {string} trackPath - Путь трека.
 * @async
 */
async function removeFromPlaylist(playlistId, trackPath) {
    const path = trackPath ?? await bridge.GetCurrentTrackPath();
    if (!path) return;

    await bridge.RemoveTrackFromPlaylist(playlistId, path);
    if (currentPlaylistId === playlistId) await openPlaylist(playlistId);

    const popup = document.getElementById('player__add-popup');
    if (!popup.classList.contains('u-hidden')) {
        openPlaylistsList();
    }
}

/**
 * Создание карточек с плейлистами.
 * @async
 */
async function loadPlaylists() {
    const container = document.getElementById('playlists-grid');

    // Получение плейлистов
    const json = await bridge.GetPlaylistsJson();
    const playlists = JSON.parse(json);
    const covers = await Promise.all(playlists.map(p => getPlaylistCoverSrc(p)));

    container.innerHTML = '';

    // Обычные плейлисты
    playlists.forEach((playlist, i) => {
        const coverSrc = covers[i];
        
        const card = document.createElement('div');
        card.className = 'playlist-card playlist-card--common cursor-pointer';
        card.innerHTML = `
            <img class='playlist-card__cover' src='${coverSrc}'>
            <div class='marquee playlist-card__title'>${escapeHtml(playlist.Name)}</div>
            <div class='playlist-card__count'>${t('playlist.tracks', { count: playlist.ActiveTrackCount })}</div>
        `;
        container.appendChild(card);

        card.addEventListener('click', () => {
            openPlaylist(playlist.Id);
            toggleTab(3);
        });
    });

    // "Создать" плейлисты
    const createCard = document.createElement('div');

    createCard.className = 'playlist-card playlist-card--create cursor-pointer';
    createCard.innerHTML = `
        <div id='playlist-card__cover--create'>
            <div id='playlist-card__plus'><img src="Image/plus.svg"></div>
        </div>
        <div id='playlist-card__title--create'>${t('playlist.newName')}</div>
    `;
    createCard.addEventListener('click', () => createPlaylist());
    container.appendChild(createCard);

    activateMarquees(document.getElementById('playlists-grid'));
}

/**
 * Список доступных плейлистов.
 * @async
 */
async function openPlaylistsList() {
    const popup = document.getElementById('player__add-popup');

    cachedPopupCurrentTrackPath = await bridge.GetCurrentTrackPath();
    const json = await bridge.GetPlaylistsJson();
    cachedPopupPlaylists = JSON.parse(json);

    await renderPlaylistPopupItems(cachedPopupPlaylists);
    popup.classList.remove('u-hidden');
}

/**
 * Отрисовывает список плейлистов в попапе добавления трека.
 * @param {Array<PlaylistData>} playlists - Массив плейлистов для отображения.
 * @async
 */
async function renderPlaylistPopupItems(playlists) {
    const seq = ++popupRenderSeq;
    const added = [];
    const options = [];

    for (const playlist of playlists) {
        const coverSrc = await getPlaylistCoverSrc(playlist);
        const isAdded = !!cachedPopupCurrentTrackPath &&
            await bridge.IsTrackInPlaylist(playlist.Id, cachedPopupCurrentTrackPath);

        const item = document.createElement('div');
        item.className = 'popup-item';
        item.innerHTML = `
            <div class='popup-item__container'>
                <div class='popup-item__cover'><img src='${coverSrc}'></div>
                <div class='marquee popup-item__name'>${escapeHtml(playlist.Name)}</div>
            </div>
            ${isAdded
                ? `<div class='cursor-pointer popup-item__check' onclick='removeFromPlaylist(${playlist.Id})'><img src='Image/check.svg'></div>`
                : `<div class='cursor-pointer popup-item__add' onclick='addToPlaylist(${playlist.Id})'></div>`}
        `;
        (isAdded ? added : options).push(item);
    }

    if (seq !== popupRenderSeq) return;   // уже идёт более новая отрисовка

    document.getElementById('player__add-popup-list-added').replaceChildren(...added);
    document.getElementById('player__add-popup-list-options').replaceChildren(...options);
    activateMarquees(document.getElementById('player__add-popup-list'));
}

/**
 * Фильтрует список плейлистов в попапе по названию.
 * @param {string} query - Текст поиска.
 */
function searchPlaylistPopup(query) {
    clearTimeout(playlistSearchDebounceTimer);
    playlistSearchDebounceTimer = setTimeout(async () => {
        const q = query.trim().toLowerCase();
        const filtered = q
            ? cachedPopupPlaylists.filter(p => p.Name.toLowerCase().includes(q))
            : cachedPopupPlaylists;

        await renderPlaylistPopupItems(filtered);
    }, 150);
}

/**
 * Закрытие списка плейлиста.
 */
function closePlaylistsList() {
    const container = document.getElementById('player__add-popup');
    container.classList.add('u-hidden');

    const searchInput = document.getElementById('playlist-popup-search-input');
    if (searchInput) searchInput.value = '';
}