using NAudio.SoundFile;
using NAudio.Wave;
using System.Diagnostics;
using System.IO;

namespace SPleer;

public class WindowsAudio : IAudioBackend
{
    private static readonly string[] SoundFileExtensions = { ".ogg", ".flac", ".aiff", ".aif", ".opus" };

    /// <summary>
    /// Открывает аудиофайл подходящим декодером: ogg, flac, aiff и opus читает
    /// SoundFileReader (библиотека sndfile.dll), остальные форматы AudioFileReader.
    /// </summary>
    /// <param name="filePath">Путь к аудиофайлу.</param>
    /// <returns>Поток декодированного звука.</returns>
    public WaveStream CreateReader(string filePath)
    {
        if (!SoundFileExtensions.Contains(Path.GetExtension(filePath).ToLowerInvariant()))
            return new AudioFileReader(filePath);

        var data = new MemoryStream(File.ReadAllBytes(filePath));
        try { return new SoundFileReader(data); }
        catch (SoundFileException) when (filePath.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase))
        {
            // в контейнере первой может идти видеообложка
            return new NAudio.Vorbis.VorbisWaveReader(filePath);
        }
    }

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