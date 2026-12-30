using NAudio.SoundFile;
using NAudio.Wave;
using NAudio.Wave.Alsa;

namespace SPleer;

public class LinuxAudio : IAudioBackend
{
    /// <summary>
    /// Открывает файл через системный libsndfile (без M4A и WMA).
    /// </summary>
    public WaveStream CreateReader(string path) => new SoundFileReader(path);

    /// <summary>
    /// Создаёт вывод через ALSA.
    /// </summary>
    public IWavePlayer CreateOutput(ISampleProvider provider)
    {
        var output = new AlsaOut();
        output.Init(provider.ToWaveProvider());
        return output;
    }
}