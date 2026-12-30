using System.Diagnostics;
using NAudio.SoundFile;
using NAudio.Wave;
using NAudio.Wave.Alsa;

namespace SPleer;

/// <summary>
/// Воспроизведение в Linux: декодирование через libsndfile и FFmpeg, вывод через ALSA.
/// </summary>
public class LinuxAudio : IAudioBackend
{
    /// <summary>
    /// Открывает файл через libsndfile. Если не справился
    /// (M4A, WMA, OGG с видеообложкой), декодирует файл через FFmpeg.
    /// </summary>
    /// <param name="path">Путь к аудиофайлу.</param>
    /// <return>Поток декодированного звука.</return>
    public WaveStream CreateReader(string path)
    {
        try { return new SoundFileReader(path); }
        catch (SoundFileException) { return DecodeWithFfmpeg(path); }
    }

    /// <inheritdoc/>
    public IWavePlayer CreateOutput(ISampleProvider provider)
    {
        var output = new AlsaOut();
        output.Init(provider.ToWaveProvider());
        return output;
    }

    /// <summary>
    /// Декодирует первую звуковую дорожку во временный WAV и загружает его в память.
    /// </summary>
    /// <param name="path">Путь к аудиофайлу.</param>
    /// <returns>Поток декодированного звука.</returns>
    /// <exception cref="InvalidDataException">FFmpeg не смог декодировать файл.</exception>
    private static WaveStream DecodeWithFfmpeg(string path)
    {
        var temp = Path.Combine(Path.GetTempPath(), $"spleer-{Guid.NewGuid():N}.wav");
        var info = new ProcessStartInfo("ffmpeg")
        {
            ArgumentList =
            {
                "-v", "error", "-nostdin",
                "-i", path,
                "-map", "0:a:0",
                "-c:a", "pcm_s16le",
                temp
            }
        };

        try
        {
            using var process = Process.Start(info)!;
            process.WaitForExit();
            
            if (process.ExitCode != 0)
                throw new InvalidDataException($"FFmpeg не смог декодировать {path}");

            // WAV целиком в памяти, временный файл сразу удаляется
            return new WaveFileReader(new MemoryStream(File.ReadAllBytes(temp)));
        }
        finally { File.Delete(temp); }
    }
}