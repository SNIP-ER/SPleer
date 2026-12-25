/**
 * Показ окошка с историей и очередью.
 */
function toggleQueuePopup() {
    const panel = document.getElementById('player__history-popup');

    if (panel.classList.contains('u-hidden')) {
        panel.classList.remove('u-hidden');
        toggleQueue(0);
    } else {
        panel.classList.add('u-hidden');
    }
}

/**
 * Скрытие окошка с историей и очередью.
 */
function closePopupQueue() {
    const panel = document.getElementById('player__history-popup');
    panel.classList.add('u-hidden');
}

/**
 * Переключение вкладок Очереди и Истории.
 * @param {int} value - 0 это Очередь, 1 это История. 
 * @async
 */
async function toggleQueue(value) {
    const queue = document.getElementById('history-popup__turn-content');
    const history = document.getElementById('history-popup__history-content');
    const queueTab = document.getElementById('history-popup__turn-title');
    const historyTab = document.getElementById('history-popup__history-title');

    if (value == 0) {
        await renderQueueTab();
        queue.classList.remove('u-hidden');
        history.classList.add('u-hidden');
        queueTab.classList.add('active');
        historyTab.classList.remove('active');
    } else if (value == 1) {
        history.classList.remove('u-hidden');
        queue.classList.add('u-hidden');
        historyTab.classList.add('active');
        queueTab.classList.remove('active');
        await renderHistory();
    }    
}

/**
 * Отрисовка треков из очереди.
 * @async
 */
async function renderQueue() {
    const listContainer = document.getElementById('turn-content__next--content');

    const json = await bridge.GetQueueJson(50);
    const queue = JSON.parse(json);

    const fragment = document.createDocumentFragment();

    queue.forEach((track, index) => {
        const row = document.createElement('div');
        const coverSrc = getTrackCoverSrc(track);

        row.className = 'queue__row';
        row.id = `queue-row-${index}`;
        row.innerHTML = `
            <div class='queue__cover'>
                <img class='queue__cover-img' src='${coverSrc}'>
            </div>
            <div class='queue__info'>
                <div class='marquee queue__title'>${escapeHtml(track.Title)}</div>
                <div class='marquee queue__col--artist'>${escapeHtml(track.Artist)}</div>
            </div>
        `;
        row.addEventListener('click', () => playFromQueue(index));
        fragment.appendChild(row);
    });

    listContainer.replaceChildren(fragment);
    activateMarquees(listContainer);
}

/**
 * Отрисовка текущего трека в блоке "Сейчас играет".
 * @async
 */
async function renderNowPlaying() {
    const container = document.getElementById('turn-content__now--content');

    const tracks = await getCachedTracks();
    const track = tracks[lastTrackIndex];

    if (!track) {
        container.replaceChildren();
        return;
    }

    const row = document.createElement('div');
    row.className = 'queue__row queue__row--now';
    row.innerHTML = `
        <div class='queue__cover'>
            <img class='queue__cover-img' src='${getTrackCoverSrc(track)}'>
        </div>
        <div class='queue__info'>
            <div class='marquee queue__title'>${escapeHtml(track.Title)}</div>
            <div class='marquee queue__col--artist'>${escapeHtml(track.Artist)}</div>
        </div>
    `;

    container.replaceChildren(row);
    activateMarquees(container);
}

/**
 * Отрисовка всей вкладки очереди: текущий трек и список ближайших.
 * @async
 */
async function renderQueueTab() {
    await Promise.all([renderNowPlaying(), renderQueue()]);
}

/**
 * Запускает трек из очереди по его позиции в списке.
 * @param {number} position - Позиция в очереди.
 * @async
 */
async function playFromQueue(position) {
    removeTrackHighlight(lastTrackIndex);
    await bridge.PlayFromQueue(position);

    lastTrackIndex = await bridge.GetCurrentTrackIndex();
    currentPlayingPath = await bridge.GetCurrentTrackPath();

    addTrackHighlight(lastTrackIndex);
    showPauseButton();
    startProgressUpdate();
    await updateUIByIndex(lastTrackIndex);
}

/**
 * Отрисовка треков из истории.
 * @async
 */
async function renderHistory() {
    const listContainer = document.getElementById('history-popup__history-content');

    const json = await bridge.GetHistoryJson(50);
    const history = JSON.parse(json);

    const fragment = document.createDocumentFragment();

    history.forEach((track, index) => {
        const row = document.createElement('div');
        const coverSrc = getTrackCoverSrc(track);

        row.className = 'queue__row';
        row.id = `history-row-${index}`;
        row.innerHTML = `
            <div class='queue__cover'>
                <img class='queue__cover-img' src='${coverSrc}'>
            </div>
            <div class='queue__info'>
                <div class='marquee queue__title'>${escapeHtml(track.Title)}</div>
                <div class='marquee queue__col--artist'>${escapeHtml(track.Artist)}</div>
            </div>
        `;
        row.addEventListener('click', () => playFromHistory(index));
        fragment.appendChild(row);
    });

    listContainer.replaceChildren(fragment);
    activateMarquees(listContainer);
}

/**
 * Запускает трек из истории по его позиции в списке истории.
 * @param {number} position - Позиция в истории (0 = самый недавний).
 * @async
 */
async function playFromHistory(position) {
    removeTrackHighlight(lastTrackIndex);
    await bridge.PlayFromHistory(position);

    lastTrackIndex = await bridge.GetCurrentTrackIndex();
    currentPlayingPath = await bridge.GetCurrentTrackPath();

    addTrackHighlight(lastTrackIndex);
    showPauseButton();
    startProgressUpdate();
    await updateUIByIndex(lastTrackIndex);
}

/**
 * Перерисовывает историю, если окно очереди/истории открыто на вкладке истории.
 */
function refreshQueuePopupIfOpen() {
    const popup = document.getElementById('player__history-popup');
    if (!popup || popup.classList.contains('u-hidden')) return;

    const historyTab = document.getElementById('history-popup__history-title');
    if (historyTab.classList.contains('active')) {
        renderHistory();
    } else {
        renderQueueTab();
    }
}

/**
 * Добавляет трек в очередь.
 * @param {string} path - Путь к файлу трека.
 * @async
 */
async function addToQueue(path) {
    await window.chrome.webview.hostObjects.musicLibrary.AddToQueue(path);
    refreshQueuePopupIfOpen();
}

/**
 * Обработчик клика по кнопке "Добавить в очередь".
 * @param {MouseEvent} e - Событие клика.
 * @param {string} path - Путь к файлу трека.
 */
function onQueueButtonClick(e, path) {
    e.stopPropagation();   // не запускать сам трек

    const img = e.currentTarget.querySelector('img');
    img?.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(0.7)' }, { transform: 'scale(1)' }],
        { duration: 250, easing: 'ease-out' }
    );

    addToQueue(path);
}