namespace SPleer;

/// <summary>
/// Действия оболочки, которые зависят от операционной системы.
/// </summary>
public interface IWindowHost
{
    /// <summary>
    /// Выполняет действие в потоке интерфейса, не дожидаясь окончания.
    /// </summary>
    void Post(Action action);
    /// <summary>
    /// Вызывает JS-код на странице.
    /// </summary>
    /// <param name="script">Код на странице.</param>
    void RunScript(string script);
    /// <summary>
    /// Начинает перетаскивание окна.
    /// </summary>
    void StartDrag();
    /// <summary>
    /// Начинает изменение размера окна.
    /// </summary>
    /// <param name="direction">left, right, top, bottom, topleft, topright, bottomleft или bottomright.</param>
    void StartResize(string direction);
    /// <summary>
    /// Сворачивает окно.
    /// </summary>
    void Minimize();
    /// <summary>
    /// Разворачивает или восстанавливает окно.
    /// </summary>
    void ToggleMaximize();
    /// <summary>
    /// Закрывает окно.
    /// </summary>
    void Close();
    /// <summary>
    /// Меняет масштаб интерфейса.
    /// </summary>
    /// <param name="factor">Коэффициент, 1.0 соответствует 100%.</param>
    void ApplyZoom(double factor);
    /// <summary>
    /// Задаёт поведение кнопки закрытия.
    /// </summary>
    /// <param name="value">Значение настройки close_btn.</param>
    void SetCloseAction(string value);
    /// <summary>
    /// Подстраивает фон окна под тему.
    /// </summary>
    /// <param name="value">Название темы.</param>
    void ApplyTheme(string value);
    /// <summary>
    /// Задаёт подписи меню трея.
    /// </summary>
    /// <param name="open">Пункт "Открыть".</param>
    /// <param name="exit">Пункт "Выход".</param>
    void SetTrayStrings(string open, string exit);
    /// <summary>
    /// Открывает диалог выбора картинки.
    /// </summary>
    /// <returns>Путь к файлу или null при отмене.</returns>
    string? PickImageFile();
    /// <summary>
    /// Открывает диалог выбора папки с музыкой.
    /// </summary>
    /// <returns>Путь к папке или null при отмене.</returns>
    string? PickFolder();
}