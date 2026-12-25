using NAudio.Dsp;
using NAudio.Wave;
using System.Diagnostics;

namespace SPleer
{
    /// <summary>
    /// Копит проигрываемые семплы и считает по ним спектр для визуализации.
    /// </summary>
    public class SpectrumAnalyzer
    {
        // 2 в степени FftPower
        private const int FftSize = 2048;
        private const int FftPower = 11;
        // задержка картинки, чтобы она не опережала звук
        private const double DelayMs = 150;
        private const double MinHz = 40;
        private const double MaxHz = 14000;

        private readonly float[] _ring = new float[65536];
        private readonly object _lock = new();
        private long _written;
        private long _lastWrite;
        private int _sampleRate = 44100;

        // количество частотных полос
        public const int BandCount = 48;

        /// <summary>
        /// Сбрасывает буфер перед новым треком.
        /// </summary>
        public void Reset(int sampleRate)
        {
            lock (_lock)
            {
                Array.Clear(_ring);
                _written = 0;
                _sampleRate = sampleRate;
            }
        }

        /// <summary>
        /// Сохраняет семплы, сводя каналы в моно. Вызывается из аудиопотока.
        /// </summary>
        public void Add(ReadOnlySpan<float> samples, int channels)
        {
            lock (_lock)
            {
                for (int i = 0; i + channels <= samples.Length; i += channels)
                {
                    float sum = 0;
                    for (int c = 0; c < channels; c++) sum += samples[i + c];
                    _ring[_written++ % _ring.Length] = sum / channels;
                }
                _lastWrite = Stopwatch.GetTimestamp();
            }
        }

        /// <summary>
        /// Уровни полос от 0 до 1, от низких частот к высоким.
        /// </summary>
        public float[] GetBands()
        {
            var bands = new float[BandCount];
            var fft = new Complex[FftSize];
            int rate;

            lock (_lock)
            {
                rate = _sampleRate;
                double sinceWrite = Stopwatch.GetElapsedTime(_lastWrite).TotalSeconds;
                long end = _written + (long)((sinceWrite - DelayMs / 1000) * rate);
                end = Math.Min(end, _written);

                if (end < FftSize) return bands;

                for (int i = 0; i < FftSize; i++)
                {
                    float sample = _ring[(end - FftSize + i) % _ring.Length];
                    fft[i].X = (float)(sample * FastFourierTransform.HannWindow(i, FftSize));
                }
            }

            FastFourierTransform.FFT(true, FftPower, fft);

            double hzPerBin = (double)rate / FftSize;
            for (int b = 0; b < BandCount; b++)
            {
                double from = MinHz * Math.Pow(MaxHz / MinHz, (double)b / BandCount);
                double to = MinHz * Math.Pow(MaxHz / MinHz, (double)(b + 1) / BandCount);
                int first = Math.Max(1, (int)(from / hzPerBin));
                int last = Math.Min(FftSize / 2 - 1, Math.Max(first, (int)(to / hzPerBin)));

                double peak = 0;
                for (int k = first; k <= last; k++)
                    peak = Math.Max(peak, Math.Sqrt(fft[k].X * fft[k].X + fft[k].Y * fft[k].Y));

                // децибелы с подъёмом верхов
                double db = 20 * Math.Log10(peak + 1e-9) + 3 * Math.Log2(from / 1000);
                bands[b] = (float)Math.Clamp((db + 65) / 50, 0, 1);
            }

            return bands;
        }
    }

    /// <summary>
    /// Пропускает звук без изменений и отдаёт копию в анализатор спектра.
    /// </summary>
    public class SpectrumSampleProvider : ISampleProvider
    {
        private readonly ISampleProvider _source;
        private readonly SpectrumAnalyzer _analyzer;

        public SpectrumSampleProvider(ISampleProvider source, SpectrumAnalyzer analyzer)
        {
            _source = source;
            _analyzer = analyzer;
            _analyzer.Reset(source.WaveFormat.SampleRate);
        }

        public WaveFormat WaveFormat => _source.WaveFormat;

        public int Read(Span<float> buffer)
        {
            int read = _source.Read(buffer);
            _analyzer.Add(buffer[..read], WaveFormat.Channels);
            return read;
        }
    }
}
