// Production RTA ABI exercised with SDK stubs. No physical device is opened.
#include "san90_sdk.cpp"
#include <atomic>
#include <cstddef>
#include <cstdlib>
#include <limits>

namespace {
constexpr size_t budget = 64u * 1024u * 1024u;
std::atomic<bool> track_allocations{false};
std::atomic<size_t> live_bytes{0}, peak_bytes{0}, blocked_allocations{0};
struct alignas(std::max_align_t) Allocation { size_t tracked; };
}

// Refuse unsafe allocations even against the unfixed shim. Tracking large
// allocations also catches retained vector capacity across valid reconfigures.
void* operator new(size_t size) {
    const bool tracked = track_allocations && size >= 4096;
    if (tracked) {
        const size_t previous = live_bytes.fetch_add(size);
        if (size > budget || previous > budget - size) {
            live_bytes.fetch_sub(size);
            ++blocked_allocations;
            throw std::bad_alloc();
        }
        size_t peak = peak_bytes.load();
        while (peak < previous + size && !peak_bytes.compare_exchange_weak(peak, previous + size)) {}
    }
    if (size > std::numeric_limits<size_t>::max() - sizeof(Allocation)) {
        if (tracked) live_bytes.fetch_sub(size);
        throw std::bad_alloc();
    }
    auto* allocation = static_cast<Allocation*>(std::malloc(sizeof(Allocation) + size));
    if (!allocation) {
        if (tracked) live_bytes.fetch_sub(size);
        throw std::bad_alloc();
    }
    allocation->tracked = tracked ? size : 0;
    return allocation + 1;
}
void operator delete(void* pointer) noexcept {
    if (!pointer) return;
    auto* allocation = static_cast<Allocation*>(pointer) - 1;
    live_bytes.fetch_sub(allocation->tracked);
    std::free(allocation);
}
void operator delete(void* pointer, size_t) noexcept { ::operator delete(pointer); }
void* operator new[](size_t size) { return ::operator new(size); }
void operator delete[](void* pointer) noexcept { ::operator delete(pointer); }
void operator delete[](void* pointer, size_t) noexcept { ::operator delete(pointer); }

static int physical_device, opened = 0, closed = 0, starts = 0, stops = 0;
static int failures = 0, candidate_error = 0, read_error = 0;
static float packet_scale = 0.5f;
static bool inject = false, reject_restore = false;
static constexpr double candidate_center = 102e6;
static RTA_FrameInfo_TypeDef good{}, malformed{};

static void check(bool condition, const char* operation, const char* reason) {
    if (!condition) {
        std::fprintf(stderr, "%s: %s\n", operation, reason);
        ++failures;
    }
}

extern "C" int Device_Open(void** slot, int, const BootProfile_TypeDef*, BootInfo_TypeDef* info) {
    ++opened;
    *slot = &physical_device;
    *info = {};
    return 0;
}
extern "C" int Device_GetHardwareState(void**, HardWareState_TypeDef* state) { *state = {}; return 0; }
extern "C" int Device_Close(void** slot) { ++closed; *slot = nullptr; return 0; }
extern "C" int RTA_ProfileDeInit(void**, RTA_Profile_TypeDef* profile) { *profile = {}; return 0; }
extern "C" int RTA_Configuration(void**, const RTA_Profile_TypeDef* input,
        RTA_Profile_TypeDef* output, RTA_FrameInfo_TypeDef* geometry) {
    if (inject && input->CenterFreq_Hz == candidate_center && candidate_error) return candidate_error;
    *output = *input;
    output->RBW_Hz = 1000;
    output->VBW_Hz = 1000;
    output->ReferenceClockFrequency = 10e6;
    *geometry = inject && (input->CenterFreq_Hz == candidate_center || reject_restore) ? malformed : good;
    return 0;
}
extern "C" int RTA_BusTriggerStart(void**) { ++starts; return 0; }
extern "C" int RTA_BusTriggerStop(void**) { ++stops; return 0; }
extern "C" int RTA_GetRealTimeSpectrum(void**, uint8_t* trace, uint16_t*,
        RTA_PlotInfo_TypeDef* plot, RTA_TriggerInfo_TypeDef* trigger, MeasAuxInfo_TypeDef*) {
    if (read_error) return read_error;
    std::fill(trace, trace + good.PacketValidPoints, 20);
    if (good.PacketValidPoints > good.FrameWidth + 17) trace[good.FrameWidth + 17] = 180;
    *plot = {packet_scale, -120.0f, 0};
    *trigger = {};
    return 0;
}
extern "C" int RTA_GetRealTimeSpectrum_Raw(void** dev, uint8_t* trace,
        RTA_PlotInfo_TypeDef* plot, RTA_TriggerInfo_TypeDef* trigger, MeasAuxInfo_TypeDef* aux) {
    return RTA_GetRealTimeSpectrum(dev, trace, nullptr, plot, trigger, aux);
}

static RTA_FrameInfo_TypeDef normal_geometry() {
    RTA_FrameInfo_TypeDef frame{};
    frame.FrameWidth = 1024;
    frame.FrameHeight = 256;
    frame.PacketCount = 7;
    frame.PacketValidPoints = 1024;
    frame.PacketSamplePoints = 2048;
    frame.StartFrequency_Hz = 99e6;
    frame.StopFrequency_Hz = 101e6;
    frame.POI = 0.001;
    return frame;
}

static San90RtaRequest request(double center = 100e6) {
    San90RtaRequest result{};
    result.center_hz = center;
    result.decimate = 1;
    result.trigger_source = Level;
    result.trigger_acq_time = 0.005;
    return result;
}

static void check_open(const char* name, bool legacy, bool accepted = false) {
    const auto allocations_before = blocked_allocations.load();
    const int starts_before = starts;
    San90RtaDevice* state = nullptr;
    San90RtaActual actual{};
    double start = 0, stop = 0;
    uint32_t points = 0;
    auto candidate = request(candidate_center);
    const int status = legacy
        ? san90_rta_open_v1(&state, candidate_center, 50e6, &start, &stop, &points)
        : san90_rta_open_v2(&state, &candidate, &actual);
    check(status == (accepted ? 0 : -102) && (state != nullptr) == accepted, name, "unexpected open result");
    check(blocked_allocations == allocations_before, name, "attempted an allocation above the host budget");
    check(starts == starts_before + accepted, name, "unexpected acquisition start");
    if (state) san90_rta_close_v1(state);
    check(san90_session.call(nullptr, [] { return san90_session.active ? 1 : 0; }) == 0,
        name, "mode owner was not released");
    check(san90_session_release_v1() == 0, name, "physical release failed");
}

int main() {
    good = normal_geometry();
    track_allocations = true;
    inject = true;
    for (bool legacy : {false, true}) {
        malformed = good;
        malformed.PacketSamplePoints = UINT32_MAX;
        check_open(legacy ? "legacy sample overflow" : "sample overflow", legacy);
        malformed = good;
        malformed.PacketValidPoints = UINT32_MAX;
        check_open(legacy ? "legacy valid overflow" : "valid overflow", legacy);
        malformed = good;
        malformed.FrameWidth = malformed.FrameHeight = 65536;
        malformed.PacketValidPoints = malformed.PacketSamplePoints = 65536;
        check_open("raw acquisition with large density dimensions", legacy, true);
        malformed.FrameHeight++;
        check_open("invalid frame height", legacy);
        malformed.FrameHeight = 1;
        const size_t axis_bytes = malformed.FrameWidth * sizeof(double);
        const size_t capture_bytes = legacy ? 0 : malformed.FrameWidth * sizeof(float);
        malformed.PacketSamplePoints = budget - axis_bytes - capture_bytes - 4096 + 1;
        check_open("raw trace and frequency axis exceed budget", legacy);
        for (double invalid : {NAN, INFINITY, -INFINITY}) {
            malformed = good;
            malformed.StartFrequency_Hz = invalid;
            check_open(legacy ? "legacy nonfinite start" : "nonfinite start", legacy);
            malformed = good;
            malformed.StopFrequency_Hz = invalid;
            check_open(legacy ? "legacy nonfinite stop" : "nonfinite stop", legacy);
        }
        malformed = good;
        malformed.StopFrequency_Hz = malformed.StartFrequency_Hz;
        check_open(legacy ? "legacy empty frequency range" : "empty frequency range", legacy);
        malformed = good;
        malformed.StartFrequency_Hz = -std::numeric_limits<double>::max();
        malformed.StopFrequency_Hz = std::numeric_limits<double>::max();
        check_open(legacy ? "legacy frequency span overflow" : "frequency span overflow", legacy);
    }

    inject = false;
    auto initial = request();
    San90RtaDevice* state = nullptr;
    San90RtaActual actual{};
    check(san90_rta_open_v2(&state, &initial, &actual) == 0, "recovery", "valid open failed after rejected geometry");
    if (state) {
        const int opens_before = opened;
        const auto allocations_before = blocked_allocations.load();
        inject = true;
        malformed = good;
        malformed.PacketSamplePoints = UINT32_MAX;
        auto candidate = request(candidate_center);
        good.PacketCount = 13;
        check(san90_rta_reconfig_v2(state, &candidate, &actual) == -102,
            "reconfigure", "invalid geometry was not rejected");
        check(blocked_allocations == allocations_before, "reconfigure", "invalid geometry reached the allocator");
        check(state->configured.CenterFreq_Hz == initial.center_hz && state->info.FrameWidth == good.FrameWidth
            && state->actual.valid && opened == opens_before, "reconfigure", "rollback did not restore the same session");
        San90RtaTriggerActual restored{};
        check(san90_rta_trigger_actual_v1(state, &restored) == 0 && restored.packet_count == 13,
            "rollback", "fixed-point capture did not report the restored packet count");
        inject = false;
        check(san90_rta_reconfig_v2(state, &initial, &actual) == 0,
            "recovery", "valid reconfiguration failed after malformed metadata");
        inject = true;
        // The SDK can also return malformed metadata while restoring the old profile.
        reject_restore = true;
        candidate_error = -7;
        const int starts_before = starts;
        check(san90_rta_reconfig_v2(state, &candidate, &actual) == -7,
            "rollback", "failed rollback lost the original configuration error");
        check(san90_rta_trigger_actual_v1(state, &restored) == 0 && !restored.valid && !restored.packet_count
            && starts == starts_before, "rollback", "failed restore left an active capture or packet count");
        check(blocked_allocations == allocations_before, "rollback", "malformed rollback reached the allocator");
        san90_rta_close_v1(state);
        state = nullptr;
    }
    inject = reject_restore = false;
    candidate_error = 0;
    check(san90_session_release_v1() == 0, "recovery", "session did not release after rollback failure");

    good = normal_geometry();
    good.PacketFrame = 3;
    good.PacketValidPoints = good.FrameWidth * good.PacketFrame;
    initial.trigger_source = Bus;
    state = nullptr;
    check(san90_rta_open_v2(&state, &initial, &actual) == 0, "packet", "adaptive open failed");
    if (state) {
        auto candidate = request(candidate_center);
        inject = true;
        candidate_error = -7;
        check(san90_rta_reconfig_v2(state, &candidate, &actual) == -7, "adaptive rollback", "fixture error lost");
        San90RtaTriggerActual restored{};
        check(san90_rta_trigger_actual_v1(state, &restored) == 0 && restored.valid && restored.packet_count == 0,
            "adaptive rollback", "undefined SDK packet count was exposed");
        inject = false;
        candidate_error = 0;
        std::vector<double> freq(good.FrameWidth);
        std::vector<float> power(good.FrameWidth);
        uint32_t points = 0;
        check(san90_rta_next_v2(state, freq.data(), power.data(), good.FrameWidth, &points) == 0,
            "packet", "adaptive read failed");
        const double expected_step = (good.StopFrequency_Hz - good.StartFrequency_Hz) / static_cast<double>(good.FrameWidth);
        check(std::abs(freq[0] - good.StartFrequency_Hz) < 1e-6
            && std::abs(freq[good.FrameWidth - 1] - (good.StartFrequency_Hz + expected_step * (good.FrameWidth - 1))) < 1e-3,
            "packet", "RTA frequency axis step must use FrameWidth (matching vendor SDK)");
        check(power[17] == -30.0f && power[16] == -110.0f,
            "packet", "adaptive trace discarded a late FFT event");
        San90RtaPacket packet{};
        check(san90_rta_packet_v1(state, nullptr, 0, &packet) == 0
            && packet.length == good.PacketValidPoints && packet.sequence == 1,
            "packet", "packet geometry or sequence lost");
        std::vector<uint8_t> samples(packet.length + 1, 99);
        check(san90_rta_packet_v1(state, samples.data(), packet.length - 1, &packet) == -100
            && samples[0] == 99, "packet", "short capacity wrote output");
        check(san90_rta_packet_v1(state, samples.data(), packet.length, &packet) == 0
            && samples[good.FrameWidth + 17] == 180 && samples[packet.length - 1] == 20
            && samples[packet.length] == 99 && packet.scale == 0.5f && packet.offset == -120.0f,
            "packet", "packet samples, calibration or output bound lost");
        San90RtaTriggerActual trigger{};
        check(san90_rta_next_v3(state, freq.data(), power.data(), good.FrameWidth, &points,
            &trigger, samples.data(), 1, &packet) == 0 && packet.sequence == 2 && points == good.FrameWidth
            && trigger.packet_index == 2, "combined read", "packet length discovery lost the acquisition");
        std::fill(samples.begin(), samples.end(), 99);
        check(san90_rta_packet_v1(state, samples.data(), packet.length, &packet) == 0 && packet.sequence == 2
            && samples[good.FrameWidth + 17] == 180 && samples.back() == 99,
            "combined read", "retrieving the cached packet lost data");
        packet_scale = -1;
        check(san90_rta_next_v3(state, freq.data(), power.data(), good.FrameWidth, &points,
            &trigger, samples.data(), packet.length, &packet) == -102 && points == good.FrameWidth,
            "combined read", "metadata failure lost successful spectrum read");
        packet_scale = 0.5f;
        read_error = -102;
        check(san90_rta_next_v3(state, freq.data(), power.data(), good.FrameWidth, &points,
            &trigger, samples.data(), packet.length, &packet) == -102 && points == 0,
            "combined read", "acquisition failure was reported as a metadata failure");
        read_error = 0;
        san90_rta_close_v1(state);
    }
    check(san90_session_release_v1() == 0, "packet", "packet session did not release");

    // Two individually valid shapes must not retain >64 MiB of vector capacity,
    // or allocate the new large buffer before retiring the previous large one.
    good = normal_geometry();
    good.FrameWidth = good.PacketValidPoints = 65536;
    good.PacketSamplePoints = budget - 4096 - good.FrameWidth * (sizeof(double) + sizeof(float));
    initial.trigger_source = Level;
    const auto allocations_before = blocked_allocations.load();
    check(san90_rta_open_v2(&state, &initial, &actual) == 0, "reshape", "valid boundary geometry was rejected");
    if (state) {
        good = normal_geometry();
        good.PacketSamplePoints = budget - 4096 - good.FrameWidth * sizeof(double);
        initial.trigger_source = Bus;
        check(san90_rta_reconfig_v2(state, &initial, &actual) == 0,
            "reshape", "replacement exceeded the live allocation budget");
        good = normal_geometry();
        check(san90_rta_reconfig_v2(state, &initial, &actual) == 0 && live_bytes < 1024 * 1024
            && blocked_allocations == allocations_before, "reshape", "smaller profile kept the old allocation");
        san90_rta_close_v1(state);
    }
    check(san90_session_finish_v1() == 0, "shutdown", "SDK session did not finish");
    check(live_bytes == 0 && peak_bytes <= budget && opened == closed,
        "shutdown", "mode buffers or physical sessions leaked");
    return failures ? 1 : 0;
}
