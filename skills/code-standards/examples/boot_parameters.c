/**
 * @file boot_parameters.c
 * @brief Update request handed from the application to the bootloader across a reset.
 */
#include "boot_parameters.h"

#include <stddef.h>
#include <string.h>

#include "cmsis_compiler.h"
#include "crc32.h"

//& Private Variables
/** @brief Request slot the bootloader reads after the reset; kept out of .bss so startup does not clear it. */
static boot_update_request_ts s_shared __attribute__((section(".noinit")));

//& Private Function Prototypes
static uint32_t boot_parameters_crc(const boot_update_request_ts* record);

//& Public Functions
boot_status_te boot_parameters_seal_request(const boot_update_request_ts* req) {
    //- Input validation
    if (req == NULL) {          // caller passed no request
        return BOOT_ERR_PARAM;  // reject: nothing to seal
    }

    //- Build the record locally
    //? The CRC must cover exactly the bytes the bootloader reads, so the record is sealed in a local copy before any of it is published.
    boot_update_request_ts local;                                // record under construction
    memset(&local, 0, sizeof(local));                            // clear every byte the CRC covers
    local.magic   = BOOT_REQUEST_MAGIC;                          // mark the slot populated
    local.command = req->command;                                // carry over the requested action
    local.flags   = req->flags;                                  // carry over the option bits
    memcpy(local.payload, req->payload, sizeof(local.payload));  // copy the update instructions
    local.crc = boot_parameters_crc(&local);                     // seal the record with its CRC

    //- Publish the record
    s_shared = local;  // hand the sealed record to the bootloader
    //! The reset must not overtake this store: keep the barrier.
    __DSB();         // drain the write buffer before the caller resets
    return BOOT_OK;  // request sealed and published
}

//& Private Functions
/**
 * @brief Compute the CRC-32 of a request record, leaving out its own crc field.
 * @param[in] record Record to checksum; never NULL.
 * @return CRC-32 over the bytes before the crc field.
 */
static uint32_t boot_parameters_crc(const boot_update_request_ts* record) {
    //- Fold every byte before the crc field
    const uint8_t* bytes = (const uint8_t*)record;                           // record viewed as raw bytes
    uint32_t       crc   = 0xFFFFFFFFUL;                                     // CRC-32 initial value
    for (uint32_t i = 0U; i < offsetof(boot_update_request_ts, crc); i++) {  // every byte the CRC covers
        crc = crc32_update(crc, bytes[i]);                                   // fold one byte into the running CRC
    }
    return ~crc;                                                             // CRC-32 final inversion
}
