using NAudio.Wave;

namespace SPleer;

/// <summary>
/// Платформенная часть воспроизведения.
/// </summary>
public interface IAudioBackend
{
    /// <summary>
    /// Открывает аудиофайл для чтения.
    /// </summary>
    /// <param name="path">Путь к файлу.</param>
    WaveStream CreateReader(string path);

    /// <summary>
    /// Создаёт устройство вывода и подключает к нему источник.
    /// </summary>
    /// <param name="provider">Источник сэмплов.</param>
    IWavePlayer CreateOutput(ISampleProvider provider);
}