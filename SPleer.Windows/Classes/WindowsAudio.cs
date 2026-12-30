using NAudio.SoundFile;
using NAudio.Wave;
using System.Diagnostics;
using System.IO;

namespace SPleer;

public class WindowsAudio : IAudioBackend
{
    // сюда перенесите из AudioPlayer:
    // SoundFileExtensions, CreateReader и CreateOutputDevice

    private readonly string[] SoundFileExtensions = { ".ogg", ".flac", ".aiff", ".aif", ".opus" };

    /// <summary>
    /// Открывает аудиофайл подходящим декодером: ogg, flac, aiff и opus читает
    /// SoundFileReader (библиотека sndfile.dll), остальные форматы AudioFileReader.
    /// </summary>
    /// <param name="filePath">Путь к аудиофайлу.</param>
    /// <returns>Поток декодированного звука.</returns>
    public WaveStream CreateReader(string filePath) =>
        SoundFileExtensions.Contains(Path.GetExtension(filePath).ToLowerInvariant())
            ? new SoundFileReader(filePath)
            : new AudioFileReader(filePath);

    /// <summary>
    /// Создаёт устройство вывода: WASAPI, при ошибке запасной WaveOut.
    /// </summary>
    /// <param name="provider">Цепочка обработки звука.</param>
    /// <returns>Инициализированное устройство, воспроизведение ещё не запущено.</returns>
    public IWavePlayer CreateOutput(ISampleProvider provider)
    {
        try
        {
            var player = new WasapiPlayerBuilder().Build();
            player.Init(provider.ToWaveProvider());
            return player;
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"WASAPI недоступен, используем WaveOut: {ex.Message}");

            var waveOut = new WaveOut();
            waveOut.Init(provider);
            return waveOut;
        }
    }
}