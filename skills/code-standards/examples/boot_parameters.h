/**
 * @file boot_parameters.h
 * @brief Update request handed from the application to the bootloader across a reset.
 */
#ifndef BOOT_PARAMETERS_H
#define BOOT_PARAMETERS_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** @brief Value of `magic` in a populated request slot. */
#define BOOT_REQUEST_MAGIC 0xB007C0DEUL

/** @brief Outcome of a boot-parameter call. */
typedef enum {
    BOOT_OK,         // request sealed and published
    BOOT_ERR_PARAM,  // caller passed no request
} boot_status_te;

/** @brief One update request, laid out as the bootloader reads it from RAM. */
typedef struct __attribute__((__packed__)) {
    uint32_t magic;        // BOOT_REQUEST_MAGIC when the slot is populated
    uint8_t  command;      // action the bootloader takes after the reset
    uint8_t  flags;        // option bits for that action
    uint8_t  payload[16];  // update instructions, 16 bytes
    uint32_t crc;          // CRC-32 over every field above
} boot_update_request_ts;

/**
 * @brief Seal an update request into the reset-persistent region.
 * @param[in] req Request to publish; must not be NULL.
 * @return Status code.
 * @retval BOOT_OK Request sealed and published.
 * @retval BOOT_ERR_PARAM @p req is NULL.
 * @note Call it last before the reset: nothing may write the region afterwards.
 */
boot_status_te boot_parameters_seal_request(const boot_update_request_ts* req);

#ifdef __cplusplus
}
#endif

#endif  // BOOT_PARAMETERS_H
