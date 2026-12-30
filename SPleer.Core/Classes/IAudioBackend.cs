using NAudio.Wave;

namespace SPleer;

public interface IAudioBackend
{
    WaveStream CreateReader(string path);
    IWavePlayer CreateOutput(ISampleProvider provider);
}