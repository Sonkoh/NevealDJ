function GetScene(): string|null {
    let currentScene: string | null = null;
    try {
        currentScene = sessionStorage.getItem('nevealdj:selectedScene');
    } catch (e) {
        currentScene = null;
    }
    return currentScene;
}

export default GetScene;