-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Nov 22, 2026 at 05:34 PM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `laundritrack`
--

-- --------------------------------------------------------

--
-- Table structure for table `admin_users`
--

CREATE TABLE `admin_users` (
  `id` int(10) UNSIGNED NOT NULL,
  `full_name` varchar(150) NOT NULL,
  `email` varchar(191) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `role` enum('admin','manager','staff') NOT NULL DEFAULT 'admin',
  `mfa_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `admin_users`
--

INSERT INTO `admin_users` (`id`, `full_name`, `email`, `password_hash`, `role`, `mfa_enabled`, `created_at`) VALUES
(1, 'LaundriTrack Admin', 'admin@laundritrack.local', '$2a$12$nsMT.XKNwy8NdWQFMr2it.5BTFvbEMSp.ZXF/xz8INhnNMje//Bpu', 'admin', 1, '2026-11-18 17:12:35');

-- --------------------------------------------------------

--
-- Table structure for table `customers`
--

CREATE TABLE `customers` (
  `id` int(10) UNSIGNED NOT NULL,
  `full_name` varchar(150) NOT NULL,
  `title` varchar(50) DEFAULT NULL,
  `gender` varchar(50) DEFAULT NULL,
  `pronouns` varchar(50) DEFAULT NULL,
  `email` varchar(191) DEFAULT NULL,
  `password_hash` varchar(255) DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `customers`
--

INSERT INTO `customers` (`id`, `full_name`, `title`, `gender`, `pronouns`, `email`, `password_hash`, `phone`, `address`, `created_at`) VALUES
(1, 'Maria Santos', NULL, NULL, NULL, 'maria@example.com', NULL, '09171234567', 'Polangui, Albay', '2026-11-18 16:42:29'),
(2, 'Juan Dela Cruz', NULL, NULL, NULL, 'juan@example.com', NULL, '09181234567', 'Polangui, Albay', '2026-11-18 16:42:29'),
(3, 'Alex Reyes', NULL, NULL, NULL, 'alex@example.com', NULL, '09191234567', 'Polangui, Albay', '2026-11-18 16:42:29'),
(4, 'Sam Garcia', NULL, NULL, NULL, 'sam@example.com', NULL, '09201234567', 'Polangui, Albay', '2026-11-18 16:42:29'),
(5, 'Jamie Cruz', NULL, NULL, NULL, 'jamie@example.com', NULL, '09211234567', 'Polangui, Albay', '2026-11-18 16:42:29'),
(6, 'keira', NULL, NULL, NULL, 'creollokeiralatasha@gmail.com', '$2a$12$WBIjVzZCXTxLbS7/XYd/1OODyQSoM4V/FjlLnDaRL4r0M/5pZhZ6S', '09451523353', 'Ligao City, Albay', '2026-11-18 21:03:01');

-- --------------------------------------------------------

--
-- Table structure for table `orders`
--

CREATE TABLE `orders` (
  `id` int(10) UNSIGNED NOT NULL,
  `order_number` varchar(30) NOT NULL,
  `order_type` enum('order','booking') NOT NULL DEFAULT 'order',
  `customer_id` int(10) UNSIGNED DEFAULT NULL,
  `items_count` int(11) NOT NULL DEFAULT 0,
  `total` decimal(10,2) NOT NULL DEFAULT 0.00,
  `status` enum('Pending','Processing','Shipped','Picked-up','Delivered','Refunded') NOT NULL DEFAULT 'Pending',
  `payment_method` varchar(20) NOT NULL DEFAULT 'cod',
  `payment_status` enum('Pending','Paid','Failed','Refunded') NOT NULL DEFAULT 'Pending',
  `payment_ref` varchar(120) DEFAULT NULL,
  `paid_at` timestamp NULL DEFAULT NULL,
  `tracking_number` varchar(80) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `delivery_lat` decimal(9,6) DEFAULT NULL,
  `delivery_lng` decimal(9,6) DEFAULT NULL,
  `location_accuracy_m` int(10) UNSIGNED DEFAULT NULL,
  `return_status` enum('None','Requested','Refunded') NOT NULL DEFAULT 'None',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `orders`
--

INSERT INTO `orders` (`id`, `order_number`, `customer_id`, `items_count`, `total`, `status`, `payment_method`, `payment_status`, `payment_ref`, `paid_at`, `tracking_number`, `address`, `return_status`, `created_at`, `updated_at`) VALUES
(1, 'LT-1001', 1, 2, 745.00, 'Pending', 'gcash', 'Paid', NULL, '2026-11-18 16:42:30', NULL, 'Polangui, Albay', 'None', '2026-11-18 16:42:30', '2026-11-18 16:42:30'),
(2, 'LT-1002', 2, 1, 500.00, 'Processing', 'cod', 'Pending', NULL, NULL, NULL, 'Polangui, Albay', 'None', '2026-11-18 16:42:30', '2026-11-18 16:42:30'),
(3, 'LT-1003', 3, 2, 795.00, 'Shipped', 'card', 'Paid', NULL, '2026-11-18 16:42:30', 'LTX-884392', 'Polangui, Albay', 'None', '2026-11-18 16:42:30', '2026-11-18 16:42:30'),
(4, 'LT-1004', 4, 1, 250.00, 'Delivered', 'cod', 'Paid', NULL, '2026-11-18 16:42:30', 'LTX-883210', 'Polangui, Albay', 'None', '2026-11-18 16:42:30', '2026-11-18 16:42:30'),
(5, 'LT-1005', 5, 1, 360.00, 'Refunded', 'maya', 'Refunded', NULL, '2026-11-18 16:42:30', NULL, 'Polangui, Albay', 'Refunded', '2026-11-18 16:42:30', '2026-11-18 17:37:38'),
(6, 'LT-3589418059', 6, 1, 525.00, 'Pending', 'cod', 'Pending', NULL, NULL, NULL, 'Ligao City, Albay', 'None', '2026-11-18 21:04:54', '2026-11-18 21:04:54'),
(7, 'LT-3091673862', 6, 1, 60.00, 'Pending', 'gcash', 'Pending', NULL, NULL, NULL, 'Ligao City, Albay', 'None', '2026-11-22 07:01:56', '2026-11-22 07:01:56'),
(8, 'LT-3097542714', 6, 1, 95.00, 'Processing', 'cod', 'Pending', NULL, NULL, NULL, 'Ligao City, Albay', 'None', '2026-11-22 07:02:55', '2026-11-22 07:03:30'),
(9, 'LT-6422860922', 6, 1, 250.00, 'Pending', 'cod', 'Pending', NULL, NULL, NULL, 'Ligao City, Albay', 'None', '2026-11-22 16:17:08', '2026-11-22 16:17:08'),
(10, 'LT-6478361075', 6, 1, 85.00, 'Pending', 'cod', 'Pending', NULL, NULL, NULL, 'Ligao City, Albay', 'None', '2026-11-22 16:26:23', '2026-11-22 16:26:23');

-- --------------------------------------------------------

--
-- Table structure for table `order_items`
--

CREATE TABLE `order_items` (
  `id` int(10) UNSIGNED NOT NULL,
  `order_id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED DEFAULT NULL,
  `product_name` varchar(150) NOT NULL,
  `variant_name` varchar(100) DEFAULT NULL,
  `quantity` decimal(10,2) NOT NULL DEFAULT 1.00,
  `unit` varchar(10) NOT NULL DEFAULT 'pc',
  `unit_price` decimal(10,2) NOT NULL,
  `booking_date` date DEFAULT NULL,
  `discount_pct` decimal(5,2) NOT NULL DEFAULT 0.00,
  `promo_title` varchar(80) DEFAULT NULL,
  `subtotal` decimal(10,2) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `order_items`
--

INSERT INTO `order_items` (`id`, `order_id`, `product_id`, `product_name`, `variant_name`, `quantity`, `unit`, `unit_price`, `booking_date`, `discount_pct`, `promo_title`, `subtotal`) VALUES
(1, 1, 1, 'Wash & Fold - Regular', 'Regular', 2.50, 'kg', 250.00, NULL, 0.00, NULL, 625.00),
(2, 1, NULL, 'Dry Cleaning - Shirt', 'Medium', 1.00, 'pc', 120.00, NULL, 0.00, NULL, 120.00),
(3, 2, 1, 'Wash & Fold - Regular', 'Regular', 2.00, 'kg', 250.00, NULL, 0.00, NULL, 500.00),
(4, 3, 2, 'Wash & Fold - Express', 'Express', 2.00, 'kg', 350.00, NULL, 0.00, NULL, 700.00),
(5, 3, 8, 'Laundry Bag', 'Navy', 1.00, 'pc', 95.00, NULL, 0.00, NULL, 95.00),
(6, 4, 1, 'Wash & Fold - Regular', 'Regular', 1.00, 'kg', 250.00, NULL, 0.00, NULL, 250.00),
(7, 5, NULL, 'Dry Cleaning - Shirt', 'Large', 3.00, 'pc', 120.00, NULL, 0.00, NULL, 360.00),
(8, 6, 2, 'Wash & Fold - Express', 'Express', 1.50, 'kg', 350.00, NULL, 0.00, NULL, 525.00),
(9, 7, 7, 'Towels & Linens', '', 1.00, 'pc', 60.00, NULL, 0.00, NULL, 60.00),
(10, 8, 8, 'Laundry Bag', 'Yellow', 1.00, 'pc', 95.00, NULL, 0.00, NULL, 95.00),
(11, 9, 1, 'Wash & Fold - Regular', 'Regular', 1.00, 'kg', 250.00, '2026-11-23', 0.00, NULL, 250.00),
(12, 10, 10, 'Fabric Conditioner 1L', 'Floral', 1.00, 'pack', 85.00, NULL, 0.00, NULL, 85.00);

-- --------------------------------------------------------

--
-- Table structure for table `products`
--

CREATE TABLE `products` (
  `id` int(10) UNSIGNED NOT NULL,
  `name` varchar(150) NOT NULL,
  `sku` varchar(80) NOT NULL,
  `category` varchar(100) NOT NULL DEFAULT 'Uncategorized',
  `price` decimal(10,2) NOT NULL,
  `unit` enum('kg','pc','pack') NOT NULL DEFAULT 'pc',
  `min_qty` decimal(6,2) NOT NULL DEFAULT 1.00,
  `stock` int(11) NOT NULL DEFAULT 0,
  `safety_stock` int(11) NOT NULL DEFAULT 0,
  `image_key` varchar(40) NOT NULL DEFAULT 'basket',
  `alt_text` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ;

--
-- Dumping data for table `products`
--

INSERT INTO `products` (`id`, `name`, `sku`, `category`, `price`, `unit`, `min_qty`, `stock`, `safety_stock`, `image_key`, `alt_text`, `created_at`, `updated_at`) VALUES
(1, 'Wash & Fold - Regular', 'LT-WF-REG', 'Wash & Fold', 250.00, 'kg', 1.00, 0, 0, 'basket', 'Neatly folded clean clothes in a laundry basket', '2026-11-18 16:42:30', '2026-11-22 15:44:02'),
(2, 'Wash & Fold - Express', 'LT-WF-EXP', 'Wash & Fold', 150.00, 'kg', 1.00, 0, 0, 'express', 'Folded clothes with an express lightning badge', '2026-11-18 16:42:30', '2026-11-22 15:44:02'),
(7, 'Towels & Linens', 'LT-BED-TWL', 'Bedding & Linens', 60.00, 'pc', 1.00, 79, 20, 'towel', 'Stack of clean folded towels', '2026-11-18 16:42:30', '2026-11-22 07:01:57'),
(8, 'Laundry Bag', 'LT-BAG-001', 'Supplies', 95.00, 'pc', 1.00, 20, 8, 'bag', 'Reusable laundry bag for customer orders', '2026-11-18 16:42:30', '2026-11-22 07:05:50'),
(9, 'Liquid Detergent 1L', 'LT-SUP-DET', 'Supplies', 120.00, 'pack', 1.00, 30, 8, 'detergent', 'Bottle of liquid laundry detergent', '2026-11-18 16:42:30', '2026-11-18 16:42:30'),
(10, 'Fabric Conditioner 1L', 'LT-SUP-FAB', 'Supplies', 85.00, 'pack', 1.00, 24, 8, 'softener', 'Bottle of fabric conditioner', '2026-11-18 16:42:30', '2026-11-22 16:26:23');

-- --------------------------------------------------------

--
-- Table structure for table `product_variants`
--

CREATE TABLE `product_variants` (
  `id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `variant_name` varchar(100) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `product_variants`
--

INSERT INTO `product_variants` (`id`, `product_id`, `variant_name`) VALUES
(1, 1, 'Regular'),
(8, 9, 'Fresh Scent'),
(9, 9, 'Unscented'),
(10, 10, 'Floral'),
(11, 10, 'Ocean'),
(12, 2, 'Express'),
(13, 8, 'Yellow'),
(14, 8, 'Navy');

-- --------------------------------------------------------

--
-- Table structure for table `promos`
--

CREATE TABLE `promos` (
  `id` int(10) UNSIGNED NOT NULL,
  `title` varchar(80) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `discount_percent` decimal(5,2) NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ;

--
-- Dumping data for table `promos`
--

INSERT INTO `promos` (`id`, `title`, `description`, `discount_percent`, `start_date`, `end_date`, `active`, `created_at`) VALUES
(1, '12.12 Promo', 'Double-twelve sale: book your Wash & Dry visit on 12.12 and save.', 12.00, '2026-12-12', '2026-12-14', 1, '2026-11-22 15:44:02'),
(2, 'Christmas Promo', 'Fresh clothes for the holidays: book a Wash & Dry visit and save.', 25.00, '2026-12-20', '2026-12-25', 1, '2026-11-22 15:44:02');

--
-- Table structure for table `push_subscriptions` (web push notifications: one row per device)
--

CREATE TABLE `push_subscriptions` (
  `id` int(10) UNSIGNED NOT NULL,
  `role` enum('admin','customer') NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `endpoint_hash` char(64) NOT NULL,
  `endpoint` text NOT NULL,
  `p256dh` varchar(255) NOT NULL,
  `auth_key` varchar(255) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Indexes for dumped tables
--

--
-- Indexes for table `admin_users`
--
ALTER TABLE `admin_users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `email` (`email`);

--
-- Indexes for table `customers`
--
ALTER TABLE `customers`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `email` (`email`);

--
-- Indexes for table `orders`
--
ALTER TABLE `orders`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `order_number` (`order_number`),
  ADD KEY `customer_id` (`customer_id`);

--
-- Indexes for table `order_items`
--
ALTER TABLE `order_items`
  ADD PRIMARY KEY (`id`),
  ADD KEY `order_id` (`order_id`),
  ADD KEY `product_id` (`product_id`);

--
-- Indexes for table `products`
--
ALTER TABLE `products`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `sku` (`sku`);

--
-- Indexes for table `product_variants`
--
ALTER TABLE `product_variants`
  ADD PRIMARY KEY (`id`),
  ADD KEY `product_id` (`product_id`);

--
-- Indexes for table `push_subscriptions`
--
ALTER TABLE `push_subscriptions`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_endpoint` (`endpoint_hash`),
  ADD KEY `idx_role_user` (`role`,`user_id`);

--
-- Indexes for table `promos`
--
ALTER TABLE `promos`
  ADD PRIMARY KEY (`id`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `admin_users`
--
ALTER TABLE `admin_users`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `customers`
--
ALTER TABLE `customers`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=7;

--
-- AUTO_INCREMENT for table `orders`
--
ALTER TABLE `orders`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=11;

--
-- AUTO_INCREMENT for table `order_items`
--
ALTER TABLE `order_items`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=13;

--
-- AUTO_INCREMENT for table `products`
--
ALTER TABLE `products`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `product_variants`
--
ALTER TABLE `product_variants`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=15;

--
-- AUTO_INCREMENT for table `push_subscriptions`
--
ALTER TABLE `push_subscriptions`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `promos`
--
ALTER TABLE `promos`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `orders`
--
ALTER TABLE `orders`
  ADD CONSTRAINT `orders_ibfk_1` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `order_items`
--
ALTER TABLE `order_items`
  ADD CONSTRAINT `order_items_ibfk_1` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `order_items_ibfk_2` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `product_variants`
--
ALTER TABLE `product_variants`
  ADD CONSTRAINT `product_variants_ibfk_1` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE;
--
-- Wash & Fold lines are appointments (booked by date, no checkout, no total)
--
UPDATE `orders` SET `order_type`='booking' WHERE `id` IN (SELECT DISTINCT `order_id` FROM `order_items` WHERE `unit`='kg');

COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
