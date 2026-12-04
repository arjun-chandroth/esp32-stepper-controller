#include <inttypes.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "driver/gpio.h"
#include "driver/ledc.h"
#include "driver/uart.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"

#define STEP_PIN GPIO_NUM_19
#define DIR_PIN GPIO_NUM_18
#define ENABLE_PIN GPIO_NUM_27

#define MIN_SPEED 50
#define MAX_SPEED 2000
#define RAMP_STEP 25
#define RAMP_INTERVAL_US 50000
#define LINK_TIMEOUT_US 1500000
#define SERIAL UART_NUM_0
#define PWM_MODE LEDC_LOW_SPEED_MODE
#define PWM_TIMER LEDC_TIMER_0
#define PWM_CHANNEL LEDC_CHANNEL_0

// A positive rate means CW in the dashboard. The wiring determines physical direction.
static int target_rate;
static int step_rate;
static int64_t last_contact;

static void stop_motor(void)
{
    gpio_set_level(ENABLE_PIN, 1);
    ledc_stop(PWM_MODE, PWM_CHANNEL, 0);
    step_rate = 0;
}

static void ramp_motor(void)
{
    int destination = target_rate;
    if ((step_rate > 0 && target_rate < 0) || (step_rate < 0 && target_rate > 0)) {
        destination = 0;
    }

    int delta = destination - step_rate;
    if (delta == 0) {
        return;
    }
    int next = step_rate + (delta > RAMP_STEP ? RAMP_STEP :
                            delta < -RAMP_STEP ? -RAMP_STEP : delta);
    if (step_rate == 0) {
        next = destination > 0 ? MIN_SPEED : -MIN_SPEED;
    } else if (abs(next) < MIN_SPEED) {
        stop_motor();
        return;
    }

    if (step_rate == 0) {
        gpio_set_level(DIR_PIN, next > 0);
    }
    ESP_ERROR_CHECK(ledc_set_freq(PWM_MODE, PWM_TIMER, abs(next)));
    if (step_rate == 0) {
        gpio_set_level(ENABLE_PIN, 0);
        ESP_ERROR_CHECK(ledc_set_duty(PWM_MODE, PWM_CHANNEL, 2048));
        ESP_ERROR_CHECK(ledc_update_duty(PWM_MODE, PWM_CHANNEL));
    }
    step_rate = next;
}

static void reply(const char *message)
{
    uart_write_bytes(SERIAL, message, strlen(message));
}

static void handle_command(const char *line)
{
    if (strcmp(line, "STOP") == 0) {
        target_rate = 0;
        stop_motor();
    } else if (strncmp(line, "RUN ", 4) == 0) {
        const char *digits = line + 4;
        if (*digits == '-') {
            ++digits;
        }
        size_t count = strspn(digits, "0123456789");
        if (count == 0 || count > 4 || digits[count] != '\0') {
            reply("ERR invalid rate\n");
            return;
        }
        int requested = atoi(line + 4);
        if (abs(requested) < MIN_SPEED || abs(requested) > MAX_SPEED) {
            reply("ERR rate out of range\n");
            return;
        }
        target_rate = requested;
    } else if (strcmp(line, "PING") != 0) {
        reply("ERR unknown command\n");
        return;
    }

    last_contact = esp_timer_get_time();
    char status[48];
    snprintf(status, sizeof(status), "STATE %d %d\n", target_rate, step_rate);
    reply(status);
}

void app_main(void)
{
    gpio_set_level(ENABLE_PIN, 1);
    const gpio_config_t outputs = {
        .pin_bit_mask = (1ULL << DIR_PIN) | (1ULL << ENABLE_PIN),
        .mode = GPIO_MODE_OUTPUT,
    };
    ESP_ERROR_CHECK(gpio_config(&outputs));

    const ledc_timer_config_t timer = {
        .speed_mode = PWM_MODE,
        .duty_resolution = LEDC_TIMER_12_BIT,
        .timer_num = PWM_TIMER,
        .freq_hz = MIN_SPEED,
        .clk_cfg = LEDC_USE_APB_CLK,
    };
    ESP_ERROR_CHECK(ledc_timer_config(&timer));
    const ledc_channel_config_t channel = {
        .gpio_num = STEP_PIN,
        .speed_mode = PWM_MODE,
        .channel = PWM_CHANNEL,
        .timer_sel = PWM_TIMER,
    };
    ESP_ERROR_CHECK(ledc_channel_config(&channel));
    stop_motor();

    const uart_config_t uart = {
        .baud_rate = 115200,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .source_clk = UART_SCLK_DEFAULT,
    };
    ESP_ERROR_CHECK(uart_param_config(SERIAL, &uart));
    ESP_ERROR_CHECK(uart_set_pin(SERIAL, GPIO_NUM_1, GPIO_NUM_3,
                                 UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE));
    ESP_ERROR_CHECK(uart_driver_install(SERIAL, 512, 0, 0, NULL, 0));

    char line[32];
    size_t used = 0;
    bool discard = false;
    int64_t next_ramp = esp_timer_get_time();
    while (true) {
        uint8_t bytes[64];
        int length = uart_read_bytes(SERIAL, bytes, sizeof(bytes), 1);
        int64_t now = esp_timer_get_time();
        if (target_rate != 0 && now - last_contact >= LINK_TIMEOUT_US) {
            target_rate = 0;
            stop_motor();
        }
        for (int i = 0; i < length; ++i) {
            uint8_t byte = bytes[i];
            if (byte == '\n') {
                if (!discard && used > 0) {
                    if (line[used - 1] == '\r') {
                        --used;
                    }
                    line[used] = '\0';
                    handle_command(line);
                }
                used = 0;
                discard = false;
            } else if (!discard) {
                if (byte == 0 || used == sizeof(line) - 1) {
                    discard = true;
                } else {
                    line[used++] = (char)byte;
                }
            }
        }
        if (now >= next_ramp) {
            ramp_motor();
            next_ramp = now + RAMP_INTERVAL_US;
        }
    }
}
