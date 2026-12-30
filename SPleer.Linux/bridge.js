window.SPLEER_COVERS = 'app://localhost/covers/';
const pending = new Map();
let nextId = 0;

const style = document.head.appendChild(document.createElement('style'));
style.textContent = `.window-btn--minimize, .window-btn--maximize, .window-btn--restore, .resize-handle { display: none !important; }`;

window.external.receiveMessage(text => {
    const message = JSON.parse(text);
    if (message.script) return (0, eval)(message.script);
    pending.get(message.id)?.(message.result);
    pending.delete(message.id);
});

window.chrome = {
    webview: {
        hostObjects: {
            musicLibrary: new Proxy({}, {
                get: (_, method) => method === 'then' ? undefined : (...args) => new Promise(resolve => {
                    const id = ++nextId;
                    pending.set(id, resolve);
                    window.external.sendMessage(JSON.stringify({ id, method, args }));
                })
            })
        }
    }
};