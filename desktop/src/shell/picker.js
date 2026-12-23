picker.onSources((sources) => {
    for (const { id, name, image } of sources) {
        const button = document.createElement('button');
        const picture = document.createElement('img');
        picture.src = image;
        picture.alt = '';
        button.title = name;
        button.append(picture, name);
        button.addEventListener('click', () => picker.choose(id));
        document.getElementById('sources').append(button);
    }
});
document.getElementById('cancel').addEventListener('click', () => picker.choose(null));
document.addEventListener('keydown', (event) => event.key === 'Escape' && picker.choose(null));
