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
 */
async function toggleQueue(value) {
    const queue = document.getElementById('history-popup__turn-content');
    const history = document.getElementById('history-popup__history-content');
    const queueTab = document.getElementById('history-popup__turn-title');
    const historyTab = document.getElementById('history-popup__history-title');

    if (value == 0) {
        // await renderQueue();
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
 * Отрисовка треков из истории.
 */
async function renderHistory() {
    const listContainer = document.getElementById('history-popup__history-content');
    listContainer.innerHTML = '';

    const json = await window.chrome.webview.hostObjects.musicLibrary.GetHistoryJson(50);
    const history = JSON.parse(json);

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
        row.addEventListener('click', () => playByPath(track.FilePath));
        listContainer.appendChild(row);
    });

    activateMarquees(listContainer);
}

/**
 * Перерисовывает историю, если окно очереди/истории сейчас открыто на вкладке истории.
 */
function refreshQueuePopupIfOpen() {
    const popup = document.getElementById('player__history-popup');
    if (!popup || popup.classList.contains('u-hidden')) return;

    const historyTab = document.getElementById('history-popup__history-title');
    if (historyTab.classList.contains('active')) {
        renderHistory();
    }
}