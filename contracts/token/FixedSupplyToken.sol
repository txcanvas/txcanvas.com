// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice All units are minted once to an explicit recipient, independent of the deployer.
contract FixedSupplyToken is ERC20 {
    uint8 private immutable _displayDecimals;

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        address recipient_,
        uint256 supply_
    ) ERC20(name_, symbol_) {
        require(bytes(name_).length > 0 && bytes(name_).length <= 64, "Invalid name");
        require(bytes(symbol_).length > 0 && bytes(symbol_).length <= 12, "Invalid symbol");
        require(decimals_ <= 18 && supply_ > 0, "Invalid supply or decimals");
        require(recipient_ != address(this), "Invalid recipient");
        _displayDecimals = decimals_;
        _mint(recipient_, supply_);
    }

    function decimals() public view override returns (uint8) {
        return _displayDecimals;
    }
}
