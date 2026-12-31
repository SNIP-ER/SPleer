// наклон обложки
const TILT_MAX_DEG = 5;
// сдвиг картинки (по краям получается половина)
const SHIFT_MAX_PCT = 3;
// запас, чтобы при сдвиге не было щелей
const IMAGE_ZOOM = 1.03;


/** 
 * Плавно ведёт CSS-переменные обложки к целевым значениям.
 */
function createSmoother(element, units) {
    const current = {}, target = {};
    let frame = 0, last = 0;

    function step(now) {
        const k = 1 - Math.exp(-(now - last) / 60);
        last = now;
        let moving = false;
        for (const name in target) {
            const from = current[name] ?? (name === '--zoom' ? 1 : 0);
            current[name] = from + (target[name] - from) * k;
            if (Math.abs(target[name] - current[name]) > 0.001) moving = true;
            element.style.setProperty(name, current[name] + (units[name] ?? ''));
        }
        frame = moving ? requestAnimationFrame(step) : 0;
    }

    return values => {
        Object.assign(target, values);
        if (!frame) {
            last = performance.now();
            frame = requestAnimationFrame(step);
        }
    };
}

/**
 * Параллакс обложки на экране Now Playing.
 */
function initCoverParallax() {
    const cover = document.getElementById('now-playing__cover');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const move = createSmoother(cover, {
        '--tilt-x': 'deg', '--tilt-y': 'deg', '--shift-x': '%', '--shift-y': '%'
    });

    cover.addEventListener('pointermove', e => {
        if (reducedMotion.matches || document.documentElement.dataset.parallax === 'false') return;

        const rect = cover.getBoundingClientRect();
        const clamp = v => Math.min(0.5, Math.max(-0.5, v));
        // Положение курсора относительно центра: от -0.5 до 0.5
        const x = clamp((e.clientX - rect.left) / rect.width - 0.5);
        const y = clamp((e.clientY - rect.top) / rect.height - 0.5);

        move({
            '--tilt-x': y * 2 * TILT_MAX_DEG, '--tilt-y': -x * 2 * TILT_MAX_DEG,
            '--shift-x': -x * SHIFT_MAX_PCT, '--shift-y': -y * SHIFT_MAX_PCT,
            '--zoom': IMAGE_ZOOM
        });
        cover.style.setProperty('--glare-x', `${(x + 0.5) * 100}%`);
        cover.style.setProperty('--glare-y', `${(y + 0.5) * 100}%`);
        cover.classList.add('tilting');
    });

    cover.addEventListener('pointerleave', () => {
        move({ '--tilt-x': 0, '--tilt-y': 0, '--shift-x': 0, '--shift-y': 0, '--zoom': 1 });
        cover.classList.remove('tilting');
    });
}

initCoverParallax();