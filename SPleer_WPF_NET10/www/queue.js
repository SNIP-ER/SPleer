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
 * Строка трека для очереди и истории; без onClick это строка "Сейчас играет". 
 * @param {string} track - Путь трека.
 */
function createQueueRow(track, onClick) {
    const row = document.createElement('div');
    row.className = onClick ? 'queue__row' : 'queue__row queue__row--now';
    row.innerHTML = `
        <div class='queue__cover'>
            <img class='queue__cover-img' src='${getTrackCoverSrc(track)}'>
        </div>
        <div class='queue__info'>
            <div class='marquee queue__title'>${escapeHtml(track.Title)}</div>
            <div class='marquee queue__col--artist'>${escapeHtml(track.Artist)}</div>
        </div>
    `;
    if (onClick) row.addEventListener('click', onClick);
    return row;
}

/**
 * Заменяет содержимое списка новыми строками и включает в них бегущую строку.
 * @param {HTMLElement} container - Список очереди или истории.
 * @param {HTMLElement[]} rows - Готовые строки треков.
 */
function fillQueueList(container, rows) {
    container.replaceChildren(...rows);
    activateMarquees(container);
}

/**
 * Отображение вкладки очереди.
 * @async
 */
async function renderQueueTab() {
    const current = (await getCachedTracks())[lastTrackIndex];
    const queue = JSON.parse(await bridge.GetQueueJson(50));

    fillQueueList(document.getElementById('turn-content__now--content'),
        current ? [createQueueRow(current)] : []);
    fillQueueList(document.getElementById('turn-content__next--content'),
        queue.map((track, i) => createQueueRow(track, () => playFromQueue(i))));
}

/**
 * Отображение истории.
 * @async
 */
async function renderHistory() {
    const history = JSON.parse(await bridge.GetHistoryJson(50));
    fillQueueList(document.getElementById('history-popup__history-content'),
        history.map((track, i) => createQueueRow(track, () => playFromHistory(i))));
}

/**
 * Запуск трека из очереди.
 * @param {number} position - Позиция трека в очереди.
 * @async
 */
async function playFromQueue(position) {
    await bridge.PlayFromQueue(position);
    await syncPlayer();
}

/**
 * Запуск трека из истории.
 * @param {number} position - Позиция трека в истории.
 * @async
 */
async function playFromHistory(position) {
    await bridge.PlayFromHistory(position);
    await syncPlayer();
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
    await bridge.AddToQueue(path);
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