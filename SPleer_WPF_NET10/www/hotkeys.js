// Ключ: код клавиши. repeat: true: срабатывает при удержании.
const HOTKEYS = {
    'Space':      { run: togglePlayPause },
    'ArrowRight': { run: () => flipTrack(0) },
    'ArrowLeft':  { run: () => flipTrack(1) },
    'ArrowUp':    { run: () => changeVolumeBy(5), repeat: true },
    'ArrowDown':  { run: () => changeVolumeBy(-5), repeat: true },
    'KeyM':       { run: toggleVolume },
    'KeyS':       { run: toggleMode },
    'KeyR':       { run: toggleRepeat },
};

/** 
 * Проверка играет ли сейчас трек. 
 */
function isPlayingNow() {
    return !document.getElementById('btn-pause').classList.contains('u-hidden');
}

/**
 * Переключение между старт/стоп.
 * @async
 */
async function togglePlayPause() {
    if (isPlayingNow()) await pause();
    else await playOrResume();
}

/**
 * Изменение громкости.
 * @param {int} delta - На сколько изменить.
 */
function changeVolumeBy(delta) {
    stopVolumeAnimation();
    const slider = document.getElementById('player__volume-slider');
    slider.value = Math.min(100, Math.max(0, parseFloat(slider.value) + delta));
    changeVolume(slider.value);
}

/** 
 * Поле, в которое пользователь печатает текст (ползунки не считаются). 
 */
function isTyping(el) {
    return !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
        (el.tagName === 'INPUT' && el.type !== 'range'));
}

document.addEventListener('keydown', (e) => {
	// чтобы не мешать системным сочетаниям
    if (e.ctrlKey || e.altKey || e.metaKey) return;
	// поиск, переименование плейлиста
    if (isTyping(e.target)) return;

    const hotkey = HOTKEYS[(e.shiftKey ? 'Shift+' : '') + e.code];
    if (!hotkey) return;

	// отключение прокрутки страницы при пробеле
    e.preventDefault();
    if (e.repeat && !hotkey.repeat) return;

    // фокус на кнопке или ползунке после клика не мешает пробелу и стрелкам
    const active = document.activeElement;
    if (active && (active.tagName === 'BUTTON' || (active.tagName === 'INPUT' && active.type === 'range')))
        active.blur();

    hotkey.run();
});