// наклон обложки
const TILT_MAX_DEG = 5;
// сдвиг картинки (по краям получается половина)
const SHIFT_MAX_PCT = 3;
// запас, чтобы при сдвиге не было щелей
const IMAGE_ZOOM = 1.03;

/**
 * Параллакс обложки на экране Now Playing.
 */
function initCoverParallax() {
    const cover = document.getElementById('now-playing__cover');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    cover.addEventListener('pointermove', e => {
        if (reducedMotion.matches || document.documentElement.dataset.parallax === 'false') return;

        const rect = cover.getBoundingClientRect();
        const clamp = v => Math.min(0.5, Math.max(-0.5, v));
        // Положение курсора относительно центра: от -0.5 до 0.5
        const x = clamp((e.clientX - rect.left) / rect.width - 0.5);
        const y = clamp((e.clientY - rect.top) / rect.height - 0.5);

        cover.style.setProperty('--tilt-x', `${y * 2 * TILT_MAX_DEG}deg`);
        cover.style.setProperty('--tilt-y', `${-x * 2 * TILT_MAX_DEG}deg`);
        cover.style.setProperty('--shift-x', `${-x * SHIFT_MAX_PCT}%`);
        cover.style.setProperty('--shift-y', `${-y * SHIFT_MAX_PCT}%`);
        cover.style.setProperty('--glare-x', `${(x + 0.5) * 100}%`);
        cover.style.setProperty('--glare-y', `${(y + 0.5) * 100}%`);
        cover.style.setProperty('--zoom', IMAGE_ZOOM);
        cover.classList.add('tilting');
    });

    cover.addEventListener('pointerleave', () => {
        ['--tilt-x', '--tilt-y', '--shift-x', '--shift-y', '--zoom']
            .forEach(name => cover.style.removeProperty(name));
        cover.classList.remove('tilting');
    });
}

initCoverParallax();